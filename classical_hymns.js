/**
 * 傳統聖詩 Google Sheet 載入引擎 (Classical Hymns Loader)
 * 取代 data.js 中的 classical_hymns_map，只要在 Google Sheet 新增或修改一列，網站即自動更新。
 * 規則：
 * 1. 不區分甲、乙、丙年（全年度通用）
 * 2. 僅使用有填寫「英文歌名」的詩歌
 * 3. 若有「中文歌名」，顯示為「英文歌名 (中文歌名)」
 * 4. 忽略「出處」與「重點」欄位
 * 5. 未對應到特定節期或節日的詩歌，自動平均分配到「常年期」各主日
 */
class ClassicalHymnsManager {
    // =========================================================================
    // 【唯一設定處】請將您的傳統聖詩 Google Sheet 網址貼在下方引號內（一般分享連結或發佈 CSV 連結皆可）
    // 提醒：Google Sheet 右上角「共用」請設為「知道連結的人均可檢視」
    // =========================================================================
    static SHEET_URL = "https://docs.google.com/spreadsheets/d/1c74U20DLAH2duB9R6CHtf5etW81yBF8IgRVJi2-hNHs/edit?usp=sharing";

    // 快取時間（毫秒）：預設 5 分鐘
    static CACHE_TTL_MS = 5 * 60 * 1000;
    static _hymns = null;
    static _fetchPromise = null;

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

    static isEnabled() {
        return Boolean((this.SHEET_URL || "").trim());
    }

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
                type: "gviz",
                url: `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:json${gidParam}`
            };
        }

        return { type: "csv", url };
    }

    static parseCSV(csvText) {
        const rows = [];
        let row = [];
        let field = "";
        let inQuotes = false;
        const text = csvText.replace(/^\uFEFF/, "");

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

    // 確定性雜湊函式（讓未標節期的詩歌穩定分散到常年期各主日，重整頁面不會亂跳）
    static hashString(str) {
        let h = 2166136261;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    }

    static classifySeasonAndDays(rawSeasonField) {
        const text = String(rawSeasonField || "").trim();
        const seasons = new Set();
        const holyDays = new Set();

        if (!text) return { seasons: [], holyDays: [] };

        for (const rule of this.SEASON_RULES) {
            if (rule.keywords.some(kw => text.includes(kw))) {
                seasons.add(rule.season);
            }
        }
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

    // 解析試算表列：僅保留有「英文歌名」者，忽略「出處」與「重點」
    static normalizeRows(rows) {
        if (!rows || rows.length === 0) return [];

        let headerIdx = -1;
        let colMap = { en: 0, zh: 1, season: 3 };

        const firstRow = rows[0].map(c => c.replace(/\s+/g, ""));
        const looksLikeHeader = firstRow.some(c =>
            /英文歌名|英文|中文歌名|中文|節期|節日|用途/.test(c)
        );

        if (looksLikeHeader) {
            headerIdx = 0;
            colMap = { en: -1, zh: -1, season: -1 };
            firstRow.forEach((h, idx) => {
                if (/英文/.test(h) && colMap.en === -1) colMap.en = idx;
                else if (/中文/.test(h) && colMap.zh === -1) colMap.zh = idx;
                else if (/節期|節日|用途/.test(h) && colMap.season === -1) colMap.season = idx;
            });
        }

        const dedupMap = new Map();

        for (let i = headerIdx + 1; i < rows.length; i++) {
            const r = rows[i];
            if (!r || r.every(c => !c)) continue;

            const en = colMap.en >= 0 ? (r[colMap.en] || "").trim() : "";
            // 規則：有英文歌名的詩歌才使用
            if (!en) continue;

            const zh = colMap.zh >= 0 ? (r[colMap.zh] || "").trim() : "";
            const rawSeason = colMap.season >= 0 ? (r[colMap.season] || "").trim() : "";
            const { seasons, holyDays } = this.classifySeasonAndDays(rawSeason);
            const isUnmapped = seasons.length === 0 && holyDays.length === 0;

            const enKey = en.toLowerCase().replace(/[^a-z0-9]/g, "");
            if (dedupMap.has(enKey)) {
                const existing = dedupMap.get(enKey);
                if (zh && !existing.zhList.includes(zh)) {
                    existing.zhList.push(zh);
                }
                seasons.forEach(s => existing.seasons.add(s));
                holyDays.forEach(d => existing.holyDays.add(d));
                if (!isUnmapped) existing.isUnmapped = false;
            } else {
                dedupMap.set(enKey, {
                    en,
                    zhList: zh ? [zh] : [],
                    seasons: new Set(seasons),
                    holyDays: new Set(holyDays),
                    isUnmapped
                });
            }
        }

        const totalBuckets = this.ORDINARY_PROPER_LABELS.length;
        const items = [];

        for (const entry of dedupMap.values()) {
            const zhCombined = entry.zhList.join(" / ");
            const display = zhCombined ? `${entry.en} (${zhCombined})` : entry.en;
            const isUnmapped = entry.seasons.size === 0 && entry.holyDays.size === 0;
            const ordinaryBucket = isUnmapped ? (this.hashString(entry.en) % totalBuckets) : -1;

            items.push({
                en: entry.en,
                zh: zhCombined,
                display,
                seasons: Array.from(entry.seasons),
                holyDays: Array.from(entry.holyDays),
                isUnmapped,
                ordinaryBucket
            });
        }

        return items;
    }

    static async loadHymns(forceRefresh = false) {
        if (!this.isEnabled()) return [];

        if (!forceRefresh && this._hymns) {
            return this._hymns;
        }

        const cacheKey = `classical_hymns_cache_${this.SHEET_URL}`;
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

    static wrapYtLink(displayText) {
        const searchKw = encodeURIComponent(displayText.replace(/：/g, " "));
        const ytUrl = `https://www.youtube.com/results?search_query=${searchKw}`;
        const safeText = String(displayText || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
        return `<a href="${ytUrl}" target="_blank" style="color: inherit; text-decoration: none;" onmouseover="this.style.color='#2563eb'" onmouseout="this.style.color='inherit'">${safeText}</a>`;
    }

    static getOrdinaryBucketForTitle(title) {
        const m = String(title || "").match(/^常年期第([一二三四五六七八九十]+)組經課/);
        if (!m) return -1;
        return this.ORDINARY_PROPER_LABELS.indexOf(m[1]);
    }

    static getHymnsForEvent(dataItem) {
        if (!this._hymns || this._hymns.length === 0) return [];

        const season = (dataItem.season || "").trim();
        const title = (dataItem.title || "").trim();
        const baseTitle = title.split(" (")[0].trim();
        const ordinaryBucket = this.getOrdinaryBucketForTitle(baseTitle);

        const matched = this._hymns.filter(item => {
            // 1. 對應到大節期（將臨期、聖誕期、顯現期、預苦期、聖週、復活期、聖靈降臨期）
            if (season && item.seasons.includes(season)) {
                return true;
            }
            // 2. 對應到特定節日或主日（如棕枝主日、受難日、復活節、聖誕節、三一主日、諸聖日、基督君王主日等）
            if (item.holyDays.some(d => baseTitle === d || baseTitle.includes(d))) {
                return true;
            }
            // 3. 未對應到節期或節日的詩歌，平均分配到常年期各主日（常年期第 1～30 組經課）
            if (item.isUnmapped && season === "Ordinary Time" && ordinaryBucket >= 0) {
                return item.ordinaryBucket === ordinaryBucket;
            }
            return false;
        });

        return matched.map(item => this.wrapYtLink(item.display));
    }
}
