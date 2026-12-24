/**
 * 傳統聖詩 Google Sheet 載入引擎 (Classical Hymns Loader)
 * 從 Google Sheet 動態讀取傳統聖詩清單，並依教會年節期與聖日自動配對。
 * 規則：
 * 1. 全年度通用（不區分甲、乙、丙年）
 * 2. 僅收錄「詩歌連結」欄位填有有效 YouTube 網址的詩歌
 * 3. 同時具備英文與中文歌名時顯示為「英文歌名 (中文歌名)」，僅其一則單獨顯示
 * 4. 未指定特定節期或聖日的詩歌，自動按歌名排序輪流分配至「常年期」各主日
 * 5. 點擊優先開啟指定 YouTube 影片連結；若檢測到影片失效，自動退回 YouTube 關鍵字搜尋
																												  
 */
class ClassicalHymnsManager {
    // =========================================================================
    // 【唯一設定處】請將您的傳統聖詩 Google Sheet 網址貼在下方引號內（一般分享連結或發佈 CSV 連結皆可）
    // 提醒：Google Sheet 右上角「共用」請設為「知道連結的人均可檢視」
    // =========================================================================
    static SHEET_URL = "https://docs.google.com/spreadsheets/d/15lQxfBPdrz7sRofjjIsHcyqRhyGV6v1Ed0JARLW-O3U/edit?usp=sharing";

    // 快取時間（毫秒）：預設 5 分鐘
    static CACHE_TTL_MS = 5 * 60 * 1000;
    static _hymns = null;
    static _fetchPromise = null;
    static _ytStatusCache = new Map();
    static _verifyScheduled = false;

    // 大節期關鍵字對照（對應 engine.js 的 season 代碼）
    static SEASON_RULES = [
        { season: "Advent", keywords: ["將臨期"] },
        { season: "Christmas", keywords: ["聖誕期", "聖誕節期"] },
        { season: "Epiphany", keywords: ["顯現期"] },
        { season: "Lent", keywords: ["預苦期"] },
        { season: "Holy Week", keywords: ["聖週", "受難週"] },
        { season: "Easter", keywords: ["復活期"] },
        { season: "Pentecost", keywords: ["聖靈降臨期"] },
        { season: "Ordinary Time", keywords: ["常年期"] }
    ];

    // 特定節日／主日關鍵字對照（對應 engine.js 的 title 中文名稱）
    static HOLY_DAY_RULES = [
        { titles: ["平安夜"], keywords: ["平安夜"] },
        { titles: ["聖誕節"], keywords: ["聖誕節"] },
        { titles: ["新年"], keywords: ["新年"] },
        { titles: ["主顯日"], keywords: ["主顯日", "顯現日"] },
        { titles: ["主奉獻日"], keywords: ["主奉獻日"] },
        { titles: ["天使報喜日"], keywords: ["天使報喜"] },
        { titles: ["耶穌受洗主日"], keywords: ["耶穌受洗"] },
        { titles: ["登山變像主日"], keywords: ["登山變像"] },
        { titles: ["聖灰日"], keywords: ["聖灰日"] },
        { titles: ["棕枝主日"], keywords: ["棕枝主日"] },
        { titles: ["主立聖餐日"], keywords: ["主立聖餐日"] },
        { titles: ["受難日"], keywords: ["受難日"] },
        { titles: ["復活節"], keywords: ["復活節"] },
        { titles: ["基督升天日"], keywords: ["升天"] },
        { titles: ["聖靈降臨主日"], keywords: ["聖靈降臨主日", "五旬節"] },
        { titles: ["三一主日"], keywords: ["三一主日"] },
        { titles: ["宗教改革日"], keywords: ["宗教改革", "改教紀念"] },
        { titles: ["諸聖日"], keywords: ["諸聖日", "諸聖主日"] },
        { titles: ["感恩節", "加拿大感恩節"], keywords: ["感恩節"] },
        { titles: ["基督君王主日"], keywords: ["基督君王", "教會年最後主日"] }
    ];

    // 中文數字對照（用於對應常年期第 1～30 組經課）
    static ORDINARY_PROPER_LABELS = [
        "一", "二", "三", "四", "五", "六", "七", "八", "九", "十",
        "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
        "二十一", "二十二", "二十三", "二十四", "二十五", "二十六", "二十七", "二十八", "二十九", "三十"
    ];

    // 檢查是否已設定 Google Sheet 連結
    static isEnabled() {
        return Boolean((this.SHEET_URL || "").trim());
    }

    // 將 Google Sheet 分享網址或發佈連結轉換為可直接請求的資料端點
    static resolveFetchConfig(rawUrl) {
        const url = (rawUrl || "").trim();
        if (!url) return null;

        if (/output=csv|format=csv/i.test(url)) {
            return { type: "csv", url };
        }

        const idMatch = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
        if (idMatch) {
            const sheetId = idMatch[1];
            const gidMatch = url.match(/[#&?]gid=(\d+)/);
            const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : "";
            return {
                type: "csv",
                url: `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv${gidParam}`
            };
        }

        return { type: "csv", url };
    }

    // 解析 RFC 4180 標準 CSV 文字（支援引號包覆、跳脫雙引號與儲存格內換行）
    static parseCSV(csvText) {
        const rows = [];
        let row = [];
        let field = "";
        let inQuotes = false;
        const text = csvText.replace(/^\uFEFF/, "");

        // 逐字走訪 CSV 字串並切分欄位與資料列
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            const next = text[i + 1];
            if (inQuotes) {
                if (ch === '"' && next === '"') {
                    field += '"';
                    i++;
                } else if (ch === '"') {
                    inQuotes = false;
                } else {
                    field += ch;
                }
            } else {
                if (ch === '"') {
                    inQuotes = true;
                } else if (ch === ',') {
                    row.push(field.trim());
                    field = "";
                } else if (ch === '\r' && next === '\n') {
                    row.push(field.trim());
                    rows.push(row);
                    row = [];
                    field = "";
                    i++;
                } else if (ch === '\n' || ch === '\r') {
                    row.push(field.trim());
                    rows.push(row);
                    row = [];
                    field = "";
                } else {
                    field += ch;
                }
            }
        }
        if (field.length > 0 || row.length > 0) {
            row.push(field.trim());
            rows.push(row);
        }
        return rows;
    }

    // 解析 Google Visualization API 回傳的 JSONP 表格結構為二維陣列
    static parseGvizJSON(rawText) {
        const start = rawText.indexOf("{");
        const end = rawText.lastIndexOf("}");
        if (start === -1 || end === -1) return [];
        const data = JSON.parse(rawText.slice(start, end + 1));
        const table = data.table || {};
        const cols = (table.cols || []).map(c => (c.label || "").trim());
        const rows = [];

        if (cols.some(Boolean)) {
            rows.push(cols);
        }
        // 逐列取出儲存格內容（優先使用格式化顯示字串 f，否則取原始值 v）
        (table.rows || []).forEach(r => {
            const cells = (r.c || []).map(cell => {
                if (!cell) return "";
                if (cell.f !== undefined && cell.f !== null) return String(cell.f).trim();
                if (cell.v !== undefined && cell.v !== null) return String(cell.v).trim();
                return "";
            });
            rows.push(cells);
        });
        return rows;
    }

																	 
	   
		 
			 
		   
			
   
		
  

    // 依「節期、節日」欄位文字比對所屬的大節期代碼與特定聖日名稱
    static classifySeasonAndDays(rawSeasonField) {
        const text = String(rawSeasonField || "").trim();
        const seasons = new Set();
        const holyDays = new Set();

        if (!text) return { seasons: [], holyDays: [] };

        // 比對大節期關鍵字
        for (const rule of this.SEASON_RULES) {
            if (rule.keywords.some(kw => text.includes(kw))) {
                seasons.add(rule.season);
            }
        }
        // 比對特定節日與主日關鍵字
        for (const rule of this.HOLY_DAY_RULES) {
            if (rule.keywords.some(kw => text.includes(kw))) {
                rule.titles.forEach(t => holyDays.add(t));
            }
        }

        return {
            seasons: Array.from(seasons),
            holyDays: Array.from(holyDays)
        };
    }

    // 解析並驗證「詩歌連結」欄位網址，擷取有效網址與 11 碼 YouTube 影片 ID
    static parseCustomLink(rawLink) {
        const text = String(rawLink || "").trim();
        if (!text) return null;

        const urlMatch = text.match(/https?:\/\/[^\s,;；)）"'<>]+/i);
        let candidate = urlMatch ? urlMatch[0] : "";
        if (!candidate && /^(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(text)) {
            candidate = "https://" + text.split(/[\s,;；)）"'<>]/)[0];
        }
        if (!candidate) return null;

        let urlObj;
        try {
            urlObj = new URL(candidate);
        } catch (_) {
            return null;
        }
        if (!/^https?:$/i.test(urlObj.protocol) || !urlObj.hostname.includes(".")) {
            return null;
        }

        const host = urlObj.hostname.toLowerCase();
        const isYt = host === "youtu.be" || host.endsWith(".youtu.be") ||
                     host === "youtube.com" || host.endsWith(".youtube.com") ||
                     host === "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com");
        if (!isYt) {
            return { url: urlObj.href, ytVideoId: "", isYt: false };
        }

        const segments = urlObj.pathname.split("/").filter(Boolean);
        let videoId = "";
        let requiresVideoId = false;

        if (host === "youtu.be" || host.endsWith(".youtu.be")) {
            requiresVideoId = true;
            videoId = segments[0] || "";
        } else if (segments[0] === "watch") {
            videoId = urlObj.searchParams.get("v") || "";
            requiresVideoId = !urlObj.searchParams.get("list");
        } else if (["live", "shorts", "embed", "v"].includes(segments[0])) {
            requiresVideoId = true;
            videoId = segments[1] || "";
        }

        if (videoId) {
            if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
            return { url: urlObj.href, ytVideoId: videoId, isYt: true };
        }
        if (requiresVideoId) {
            return null;
        }
        return { url: urlObj.href, ytVideoId: "", isYt: true };
    }

    // 非同步檢測指定 YouTube 影片是否仍有效（先查 oEmbed，無法判定時改測縮圖寬度）
    static async checkYouTubeVideoAlive(videoId) {
        if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) return false;
        if (this._ytStatusCache.has(videoId)) {
            return this._ytStatusCache.get(videoId);
        }

        if (typeof navigator !== "undefined" && navigator.onLine === false) {
            return true;
        }

        let isAlive = true;
        let decidedByOembed = false;

        try {
            const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
            const res = await fetch(oembedUrl);
            if (res.status === 200) {
                isAlive = true;
                decidedByOembed = true;
            } else if (res.status === 404 || res.status === 400) {
                isAlive = false;
                decidedByOembed = true;
            }
        } catch (_) {}

        if (!decidedByOembed) {
            isAlive = await new Promise(resolve => {
                const img = new Image();
                const timer = setTimeout(() => resolve(true), 4000);
                img.onload = () => {
                    clearTimeout(timer);
                    // 正常影片 mqdefault 必為 320x180；失效、刪除或私人影片會回傳 120x90 預設圖
                    resolve(img.naturalWidth > 120);
                };
                img.onerror = () => {
                    clearTimeout(timer);
                    resolve(typeof navigator !== "undefined" && navigator.onLine === false);
                };
                img.src = `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
            });
        }

        if (typeof navigator === "undefined" || navigator.onLine !== false) {
            this._ytStatusCache.set(videoId, isAlive);
        }
        return isAlive;
    }

    // 排程於畫面渲染完成後在背景執行 YouTube 連結有效性檢查
    static scheduleLinkVerification() {
        if (this._verifyScheduled || typeof document === "undefined") return;
        this._verifyScheduled = true;
        setTimeout(() => {
            this._verifyScheduled = false;
            this.verifyRenderedLinks();
        }, 0);
    }

    // 檢查畫面上已渲染的傳統聖詩連結，若影片已失效則自動替換為搜尋備援網址
    static async verifyRenderedLinks() {
        if (typeof document === "undefined") return;
        const anchors = Array.from(document.querySelectorAll("a[data-classical-yt-id][data-fallback-href]"));
        if (anchors.length === 0) return;

        await Promise.all(anchors.map(async (el) => {
            const vid = el.getAttribute("data-classical-yt-id");
            const fallbackHref = el.getAttribute("data-fallback-href");
            el.removeAttribute("data-classical-yt-id");
            if (!vid || !fallbackHref) return;

            const alive = await this.checkYouTubeVideoAlive(vid);
            if (!alive) {
                el.href = fallbackHref;
            }
        }));
    }

    // 將試算表二維陣列正規化為傳統聖詩物件清單（自動辨識標題欄位並合併同名曲目）
    static normalizeRows(rows) {
        if (!rows || rows.length === 0) return [];

        let headerIdx = -1;
        let colMap = { en: 0, zh: 1, season: 3, link: 5 };

        const firstRow = rows[0].map(c => c.replace(/\s+/g, ""));
        const looksLikeHeader = firstRow.some(c =>
            /英文歌名|英文|中文歌名|中文|節期|節日|用途|詩歌連結/.test(c)
        );

        if (looksLikeHeader) {
            headerIdx = 0;
            colMap = { en: -1, zh: -1, season: -1, link: -1 };
            firstRow.forEach((h, idx) => {
                if (/英文/.test(h) && colMap.en === -1) colMap.en = idx;
                else if (/中文/.test(h) && colMap.zh === -1) colMap.zh = idx;
                else if (/節期|節日|用途/.test(h) && colMap.season === -1) colMap.season = idx;
                else if (/詩歌連結|連結|網址/.test(h) && colMap.link === -1) colMap.link = idx;
            });
        }

        const dedupMap = new Map();

        // 逐列讀取歌名、節期與連結，並以歌名鍵值去重合併
        for (let i = headerIdx + 1; i < rows.length; i++) {
            const r = rows[i];
            if (!r || r.every(c => !c)) continue;

            const en = colMap.en >= 0 ? (r[colMap.en] || "").trim() : "";
			   
		 

            const zh = colMap.zh >= 0 ? (r[colMap.zh] || "").trim() : "";
            if (!en && !zh) continue;

            const rawSeason = colMap.season >= 0 ? (r[colMap.season] || "").trim() : "";
            const rawLink = colMap.link >= 0 ? (r[colMap.link] || "").trim() : "";
            const customLink = this.parseCustomLink(rawLink);
            // 僅收錄填有有效 YouTube 連結的曲目
            if (!customLink || !customLink.isYt) continue;

            const { seasons, holyDays } = this.classifySeasonAndDays(rawSeason);
            const isUnmapped = seasons.length === 0 && holyDays.length === 0;

            const cleanEn = en.toLowerCase().replace(/[^a-z0-9]/g, "");
            const enKey = cleanEn ? cleanEn : `zh:${zh.replace(/\s+/g, "")}`;
            if (dedupMap.has(enKey)) {
                const existing = dedupMap.get(enKey);
                if (zh && !existing.zhList.includes(zh)) {
                    existing.zhList.push(zh);
                }
                if (customLink && !existing.customLink) {
                    existing.customLink = customLink;
                }
                seasons.forEach(s => existing.seasons.add(s));
                holyDays.forEach(d => existing.holyDays.add(d));
                if (!isUnmapped) existing.isUnmapped = false;
            } else {
                dedupMap.set(enKey, {
                    en,
                    zhList: zh ? [zh] : [],
                    customLink,
                    seasons: new Set(seasons),
                    holyDays: new Set(holyDays),
                    isUnmapped
                });
            }
        }

				
        const items = [];

        // 將去重後的曲目組裝為最終顯示格式與分類標籤
        for (const entry of dedupMap.values()) {
            const zhCombined = entry.zhList.join(" / ");
            const display = (entry.en && zhCombined) ? `${entry.en} (${zhCombined})` : (entry.en || zhCombined);
            const nonOrdinarySeasons = Array.from(entry.seasons).filter(s => s !== "Ordinary Time" && s !== "Pentecost");
            const holyDaysArr = Array.from(entry.holyDays);
            // 留白未填節期（或標註常年期／聖靈降臨期）的詩歌，統一納入常年期（聖靈降臨期）輪流分配池
            const isOrdinaryPool = (nonOrdinarySeasons.length === 0 && holyDaysArr.length === 0) ||
                                   entry.seasons.has("Ordinary Time") ||
                                   entry.seasons.has("Pentecost");

            items.push({
                en: entry.en,
                zh: zhCombined,
                display,
                customLink: entry.customLink || null,
                seasons: nonOrdinarySeasons,
                holyDays: holyDaysArr,
                isOrdinaryPool

            });
        }

        return items;
    }

    // 載入並快取傳統聖詩清單（優先讀取記憶體與 sessionStorage 快取）
    static async loadHymns(forceRefresh = false) {
        if (!this.isEnabled()) return [];

        if (!forceRefresh && this._hymns) {
            return this._hymns;
        }

        const cacheKey = `classical_hymns_cache_v3_${this.SHEET_URL}`;
        if (!forceRefresh) {
            try {
                const cachedRaw = sessionStorage.getItem(cacheKey);
                if (cachedRaw) {
                    const parsedCache = JSON.parse(cachedRaw);
                    if (Date.now() - parsedCache.ts < this.CACHE_TTL_MS) {
                        this._hymns = parsedCache.items;
                        return this._hymns;
                    }
                }
            } catch (_) {}
        }

        if (this._fetchPromise) return this._fetchPromise;

        const cfg = this.resolveFetchConfig(this.SHEET_URL);
        if (!cfg) return [];

        this._fetchPromise = (async () => {
            try {
                const res = await fetch(cfg.url, { cache: "no-store" });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const text = await res.text();
                const rows = cfg.type === "gviz" ? this.parseGvizJSON(text) : this.parseCSV(text);
                const items = this.normalizeRows(rows);
                this._hymns = items;
                try {
                    sessionStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), items }));
                } catch (_) {}
                return items;
            } catch (err) {
                console.warn("[ClassicalHymns] 讀取 Google Sheet 失敗：", err);
                return this._hymns || [];
            } finally {
                this._fetchPromise = null;
            }
        })();

        return this._fetchPromise;
    }

    // 轉義 HTML 特殊字元
    static escapeHtml(str) {

																	 
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    // 產生詩歌超連結 HTML（優先使用指定連結，並掛載背景有效性檢測屬性）
    static wrapYtLink(displayText, customLink = null) {
        const searchKw = encodeURIComponent(displayText.replace(/：/g, " "));
        const fallbackUrl = `https://www.youtube.com/results?search_query=${searchKw}`;
        const safeText = this.escapeHtml(displayText);

        let targetUrl = fallbackUrl;
        let extraAttrs = "";

        if (customLink && customLink.url) {
            const vid = customLink.ytVideoId || "";
            if (vid && this._ytStatusCache.get(vid) === false) {
                targetUrl = fallbackUrl;
            } else {
                targetUrl = customLink.url;
                if (vid && !this._ytStatusCache.has(vid)) {
                    extraAttrs = ` data-classical-yt-id="${this.escapeHtml(vid)}" data-fallback-href="${this.escapeHtml(fallbackUrl)}"`;
                    this.scheduleLinkVerification();
                }
            }
        }

        const safeHref = this.escapeHtml(targetUrl);
        return `<a href="${safeHref}"${extraAttrs} target="_blank" style="color: inherit; text-decoration: none;" onmouseover="this.style.color='#2563eb'" onmouseout="this.style.color='inherit'">${safeText}</a>`;
    }

    // 五大節期各主日清單（用於將該節期詩歌平均分配至各主日）
    static SEASON_SUNDAY_MAP = {
        "Advent": ["將臨期第一主日", "將臨期第二主日", "將臨期第三主日", "將臨期第四主日"],
        "Christmas": ["聖誕期第一主日", "聖誕期第二主日"],
        "Epiphany": ["顯現後第二主日", "顯現後第三主日", "顯現後第四主日", "顯現後第五主日", "顯現後第六主日", "顯現後第七主日", "顯現後第八主日"],
        "Lent": ["預苦期第一主日", "預苦期第二主日", "預苦期第三主日", "預苦期第四主日", "預苦期第五主日"],
        "Easter": ["復活期第二主日", "復活期第三主日", "復活期第四主日", "復活期第五主日", "復活期第六主日", "復活期第七主日"]
    };

    // 查詢當前主日在所屬大節期中的順位索引與總主日數
    static getSeasonBucketInfo(season, title) {
        const labels = this.SEASON_SUNDAY_MAP[season];
        if (!labels) return null;
        const idx = labels.indexOf(title);
        if (idx === -1) return null;
        return { index: idx, total: labels.length };
    }

    // 解析常年期主日標題中的經課組別索引（第 1～30 組對應 0～29）
    static getOrdinaryBucketForTitle(title) {
        const m = String(title || "").match(/^常年期第([一二三四五六七八九十]+)組經課/);
        if (!m) return -1;
        return this.ORDINARY_PROPER_LABELS.indexOf(m[1]);
    }

    // 按歌名排序後輪流發牌（同主日內保留試算表原始上下順序）
    static pickRoundRobin(pool, bucketIndex, totalBuckets) {
        if (!pool || pool.length === 0 || bucketIndex < 0 || totalBuckets <= 0) return [];
        const sorted = pool.slice().sort((a, b) => {
            const rawA = a.en || a.zh || a.display || "";
            const rawB = b.en || b.zh || b.display || "";
            const ka = rawA.toLowerCase();
            const kb = rawB.toLowerCase();
            if (ka !== kb) return ka < kb ? -1 : 1;
            return rawA < rawB ? -1 : (rawA > rawB ? 1 : 0);
        });
        if (sorted.length < totalBuckets) {
            return [sorted[bucketIndex % sorted.length]];
        }
        const pickedSet = new Set(
            sorted.filter((_, idx) => (idx % totalBuckets) === bucketIndex)
        );
        return pool.filter(item => pickedSet.has(item));
    }

    // 依當日經課事件（特定聖日、五大節期主日或常年期組別）取得對應的傳統聖詩連結清單
    static getHymnsForEvent(dataItem) {
        if (!this._hymns || this._hymns.length === 0) return [];

        const season = (dataItem.season || "").trim();
        const title = (dataItem.title || "").trim();
        const baseTitle = title.split(" (")[0].trim();
        const ordinaryBucket = this.getOrdinaryBucketForTitle(baseTitle);

		const isHolyDay = this.HOLY_DAY_RULES.some(rule =>
            rule.titles.some(d => baseTitle === d || baseTitle.includes(d))
        );

        // 若當天為特定節日／主日，只顯示該節日專屬詩歌，不混入所屬大節期詩歌
        if (isHolyDay) {
            const holyMatched = this._hymns.filter(item =>
                item.holyDays.some(d => baseTitle === d || baseTitle.includes(d))
            );
            return holyMatched.map(item => this.wrapYtLink(item.display, item.customLink));
        }

        // 將臨期、聖誕期、顯現期、預苦期、復活期：按歌名排序後輪流分配至各主日
        const seasonBucket = this.getSeasonBucketInfo(season, baseTitle);
        if (seasonBucket) {
            const seasonPool = this._hymns.filter(item => item.seasons.includes(season));
            const pickedItems = this.pickRoundRobin(seasonPool, seasonBucket.index, seasonBucket.total);
            return pickedItems.map(item => this.wrapYtLink(item.display, item.customLink));
        }

        const ordinaryPickedSet = (season === "Ordinary Time" && ordinaryBucket >= 0)
            ? new Set(this.pickRoundRobin(
                this._hymns.filter(item => item.isOrdinaryPool || item.isUnmapped),
                ordinaryBucket,
                this.ORDINARY_PROPER_LABELS.length
            ))
            : null;

        const matched = this._hymns.filter(item => {
            // 1. 其他未分桶的大節期（如聖週平日）

																			
	
																																									 
            if (season && item.seasons.includes(season)) {
                return true;
            }
            // 2. 留白或標註常年期（聖靈降臨期）的詩歌，平均分配到常年期各主日（常年期第 1～30 組經課）
            if ((item.isOrdinaryPool || item.isUnmapped) && ordinaryPickedSet) {
                return ordinaryPickedSet.has(item);
            }
            return false;
        });

        return matched.map(item => this.wrapYtLink(item.display, item.customLink));
    }
}
