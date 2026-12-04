/**
 * 現代詩歌 Google Sheet 載入引擎 (Modern Hymns Loader)
 * 取代 data.js 中的 hymn_map，只要在 Google Sheet 新增或修改一列，網站即自動更新。
 * 規則：
 * 1. 網頁上僅顯示純「歌名」（不顯示樂團名稱）
 * 2. 依「節期、節日」欄位對應至教會年各節期與聖日
 * 3. 「節期、節日」留白（或填寫常年期）的詩歌，自動平均分配到「常年期」各主日
 */
class ModernHymnsManager {
    // =========================================================================
    // 【唯一設定處】請將您的現代詩歌 Google Sheet 網址貼在下方引號內（一般分享連結或發佈 CSV 連結皆可）
    // 提醒：Google Sheet 右上角「共用」請設為「知道連結的人均可檢視」
    // =========================================================================
    static SHEET_URL = "https://docs.google.com/spreadsheets/d/1GIHzhHbUJIk-nK5_wVTNwxuhkm0kwamISNYmq1cgqpI/edit?usp=sharing";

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
        { titles: ["聖週六"], keywords: ["聖週六"] },
        { titles: ["復活節"], keywords: ["復活節"] },
        { titles: ["基督升天日"], keywords: ["升天"] },
        { titles: ["聖靈降臨主日"], keywords: ["聖靈降臨主日", "五旬節"] },
        { titles: ["三一主日"], keywords: ["三一主日"] },
        { titles: ["聖十字架日"], keywords: ["聖十字架"] },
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

    // 確定性雜湊函式（讓留白未標節期的詩歌穩定分散到常年期各主日，重整頁面不會亂跳）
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

    // 解析試算表列：網頁僅顯示純「歌名」，樂團欄位僅輔助提升 YouTube 搜尋準確度
    static normalizeRows(rows) {
        if (!rows || rows.length === 0) return [];

        let headerIdx = -1;
        let colMap = { title: 0, season: 1, band: 2 };

        const firstRow = rows[0].map(c => c.replace(/\s+/g, ""));
        const looksLikeHeader = firstRow.some(c =>
            /歌名|詩歌|節期|節日|用途|樂團|歌手|參考/.test(c)
        );

        if (looksLikeHeader) {
            headerIdx = 0;
            colMap = { title: -1, season: -1, band: -1 };
            firstRow.forEach((h, idx) => {
                if (/歌名|詩歌名稱|曲名/.test(h) && colMap.title === -1) colMap.title = idx;
                else if (/節期|節日|用途/.test(h) && colMap.season === -1) colMap.season = idx;
                else if (/樂團|歌手|參考|版本/.test(h) && colMap.band === -1) colMap.band = idx;
            });
            if (colMap.title === -1) colMap.title = 0;
        }

        const dedupMap = new Map();

        for (let i = headerIdx + 1; i < rows.length; i++) {
            const r = rows[i];
            if (!r || r.every(c => !c)) continue;

            const title = colMap.title >= 0 ? (r[colMap.title] || "").trim() : "";
            if (!title) continue;

            const rawSeason = colMap.season >= 0 ? (r[colMap.season] || "").trim() : "";
            const band = colMap.band >= 0 ? (r[colMap.band] || "").trim() : "";
            const { seasons, holyDays } = this.classifySeasonAndDays(rawSeason);

            if (dedupMap.has(title)) {
                const existing = dedupMap.get(title);
                if (band && !existing.band) existing.band = band;
                seasons.forEach(s => existing.seasons.add(s));
                holyDays.forEach(d => existing.holyDays.add(d));
            } else {
                dedupMap.set(title, {
                    title,
                    band,
                    seasons: new Set(seasons),
                    holyDays: new Set(holyDays)
                });
            }
        }

        const totalBuckets = this.ORDINARY_PROPER_LABELS.length;
        const items = [];

        for (const entry of dedupMap.values()) {
            const nonOrdinarySeasons = Array.from(entry.seasons).filter(s => s !== "Ordinary Time");
            const holyDaysArr = Array.from(entry.holyDays);
            // 留白未填節期（或僅標註常年期）的詩歌，自動納入常年期分配池
            const isOrdinaryPool = (nonOrdinarySeasons.length === 0 && holyDaysArr.length === 0) ||
                                   entry.seasons.has("Ordinary Time");
            const ordinaryBucket = isOrdinaryPool ? (this.hashString(entry.title) % totalBuckets) : -1;
            const firstBand = entry.band ? entry.band.split("/")[0].trim() : "";
            const ytQuery = firstBand ? `${firstBand} ${entry.title}` : `${entry.title} 詩歌`;

            items.push({
                title: entry.title,
                display: entry.title, // 嚴格只顯示歌名
                ytQuery,
                seasons: nonOrdinarySeasons,
                holyDays: holyDaysArr,
                isOrdinaryPool,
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

        const cacheKey = `modern_hymns_cache_${this.SHEET_URL}`;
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
                console.warn("[ModernHymns] 讀取 Google Sheet 失敗：", err);
                return this._hymns || [];
            } finally {
                this._fetchPromise = null;
            }
        })();

        return this._fetchPromise;
    }

    static wrapYtLink(displayText, ytQuery) {
        const searchKw = encodeURIComponent(ytQuery || displayText);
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
            // 2. 對應到特定節日或主日（如聖誕節、受難日、復活節、聖靈降臨主日、三一主日、感恩節、基督君王主日等）
            if (item.holyDays.some(d => baseTitle === d || baseTitle.includes(d))) {
                return true;
            }
            // 3. 留白未對應節期或節日的詩歌，平均分配到常年期各主日（常年期第 1～30 組經課）
            if (item.isOrdinaryPool && season === "Ordinary Time" && ordinaryBucket >= 0) {
                return item.ordinaryBucket === ordinaryBucket;
            }
            return false;
        });

        return matched.map(item => this.wrapYtLink(item.display, item.ytQuery));
    }
}
