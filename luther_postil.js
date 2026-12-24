/**
 * 馬丁路德講道集金句引擎 (Martin Luther's Church Postil Quote Loader)
 * 支援直接讀取 Google Sheet（一般分享連結或發佈為 CSV 連結皆可），
 * 自動依「節期節日 / 日期」或「相關經文範圍」配對至對應的主日與節日。
 */
class LutherPostilManager {
    // =========================================================================
    // 【唯一設定處】請將您的 Google Sheet 網址貼在下方引號內（一般分享連結或發佈 CSV 連結皆可）
    // 提醒：Google Sheet 右上角「共用」請設為「知道連結的人均可檢視」
    // =========================================================================
    static SHEET_URL = "https://docs.google.com/spreadsheets/d/16D_0hhNVXdAwgTGZeOoGyw_bnO1hKz2_IKt4DXyE-Pg/edit?usp=sharing";

    // 快取時間（毫秒）：預設 5 分鐘，切換日期時秒開，重新整理或過 5 分鐘會自動抓最新金句
    static CACHE_TTL_MS = 5 * 60 * 1000;
    static _quotes = null;
    static _fetchPromise = null;

    // 大節期英文代碼與中文名稱對照（支援以大節期名稱配對，且「聖靈降臨期」與「常年期」互通）
    static SEASON_ZH_MAP = {
        "Advent": "將臨期",
        "Christmas": "聖誕期",
        "Epiphany": "顯現期",
        "Lent": "預苦期",
        "Holy Week": "聖週",
        "Easter": "復活期",
        "Pentecost": "聖靈降臨期",
        "Ordinary Time": "常年期"
    };

    static SEASON_EN_MAP = {
        "advent": "將臨期",
        "christmas": "聖誕期",
        "epiphany": "顯現期",
        "lent": "預苦期",
        "holy week": "聖週",
        "holyweek": "聖週",
        "easter": "復活期",
        "pentecost": "聖靈降臨期",
        "ordinary time": "常年期",
        "ordinary": "常年期"
    };

    // 聖經書卷簡稱對照表（支援全名與常見和合本簡稱）
    static BOOK_ALIASES = {
        "創": "創世記", "出": "出埃及記", "利": "利未記", "民": "民數記", "申": "申命記",
        "書": "約書亞記", "士": "士師記", "得": "路得記", "撒上": "撒母耳記上", "撒下": "撒母耳記下",
        "王上": "列王紀上", "王下": "列王紀下", "代上": "歷代志上", "代下": "歷代志下",
        "拉": "以斯拉記", "尼": "尼希米記", "斯": "以斯帖記", "伯": "約伯記",
        "詩": "詩篇", "箴": "箴言", "傳": "傳道書", "歌": "雅歌",
        "賽": "以賽亞書", "耶": "耶利米書", "哀": "耶利米哀歌", "結": "以西結書", "但": "但以理書",
        "何": "何西阿書", "珥": "約珥書", "摩": "阿摩司書", "俄": "俄巴底亞書", "拿": "約拿書",
        "彌": "彌迦書", "鴻": "那鴻書", "哈": "哈巴谷書", "番": "西番雅書", "該": "哈該書",
        "亞": "撒迦利亞書", "瑪": "瑪拉基書",
        "太": "馬太福音", "可": "馬可福音", "路": "路加福音", "約": "約翰福音", "徒": "使徒行傳",
        "羅": "羅馬書", "林前": "哥林多前書", "林後": "哥林多後書", "加": "加拉太書",
        "弗": "以弗所書", "腓": "腓立比書", "西": "歌羅西書",
        "帖前": "帖撒羅尼迦前書", "帖後": "帖撒羅尼迦後書",
        "提前": "提摩太前書", "提後": "提摩太後書", "多": "提多書", "門": "腓利門書",
        "來": "希伯來書", "雅": "雅各書", "彼前": "彼得前書", "彼後": "彼得後書",
        "約一": "約翰一書", "約二": "約翰二書", "約三": "約翰三書", "猶": "猶大書", "啟": "啟示錄"
    };

    // 路德《教會年講道集》(Church Postil) 傳統一年經課對照表（當使用者只貼經文、未填節日名稱時自動反查）
    static POSTIL_PERICOPE_MAP = [
        { ref: "馬太福音 21:1-9", targets: ["將臨期第一主日", "棕枝主日"] },
        { ref: "羅馬書 13:11-14", targets: ["將臨期第一主日"] },
        { ref: "路加福音 21:25-36", targets: ["將臨期第二主日"] },
        { ref: "羅馬書 15:4-13", targets: ["將臨期第二主日"] },
        { ref: "馬太福音 11:2-10", targets: ["將臨期第三主日"] },
        { ref: "哥林多前書 4:1-5", targets: ["將臨期第三主日"] },
        { ref: "約翰福音 1:19-28", targets: ["將臨期第四主日"] },
        { ref: "腓立比書 4:4-7", targets: ["將臨期第四主日"] },
        { ref: "路加福音 2:1-14", targets: ["聖誕節", "平安夜"] },
        { ref: "提多書 2:11-14", targets: ["聖誕節", "平安夜"] },
        { ref: "路加福音 2:15-20", targets: ["聖誕節"] },
        { ref: "提多書 3:4-7", targets: ["聖誕節"] },
        { ref: "約翰福音 1:1-14", targets: ["聖誕節"] },
        { ref: "希伯來書 1:1-12", targets: ["聖誕節"] },
        { ref: "路加福音 2:33-40", targets: ["聖誕期第一主日"] },
        { ref: "加拉太書 4:1-7", targets: ["聖誕期第一主日"] },
        { ref: "路加福音 2:21", targets: ["新年"] },
        { ref: "加拉太書 3:23-29", targets: ["新年"] },
        { ref: "馬太福音 2:1-12", targets: ["主顯日"] },
        { ref: "以賽亞書 60:1-6", targets: ["主顯日"] },
        { ref: "路加福音 2:41-52", targets: ["顯現後第一主日", "耶穌受洗主日"] },
        { ref: "羅馬書 12:1-6", targets: ["顯現後第一主日", "耶穌受洗主日"] },
        { ref: "約翰福音 2:1-11", targets: ["顯現後第二主日"] },
        { ref: "羅馬書 12:6-16", targets: ["顯現後第二主日"] },
        { ref: "馬太福音 8:1-13", targets: ["顯現後第三主日"] },
        { ref: "羅馬書 12:16-21", targets: ["顯現後第三主日"] },
        { ref: "馬太福音 8:23-27", targets: ["顯現後第四主日"] },
        { ref: "羅馬書 13:8-10", targets: ["顯現後第四主日"] },
        { ref: "馬太福音 13:24-30", targets: ["顯現後第五主日"] },
        { ref: "歌羅西書 3:12-17", targets: ["顯現後第五主日"] },
        { ref: "馬太福音 17:1-9", targets: ["登山變像主日"] },
        { ref: "彼得後書 1:16-21", targets: ["登山變像主日"] },
        { ref: "路加福音 2:22-32", targets: ["主奉獻日"] },
        { ref: "路加福音 1:26-38", targets: ["天使報喜日"] },
        { ref: "馬太福音 4:1-11", targets: ["預苦期第一主日"] },
        { ref: "哥林多後書 6:1-10", targets: ["預苦期第一主日"] },
        { ref: "馬太福音 15:21-28", targets: ["預苦期第二主日"] },
        { ref: "帖撒羅尼迦前書 4:1-7", targets: ["預苦期第二主日"] },
        { ref: "路加福音 11:14-28", targets: ["預苦期第三主日"] },
        { ref: "以弗所書 5:1-9", targets: ["預苦期第三主日"] },
        { ref: "約翰福音 6:1-15", targets: ["預苦期第四主日"] },
        { ref: "加拉太書 4:21-31", targets: ["預苦期第四主日"] },
        { ref: "約翰福音 8:46-59", targets: ["預苦期第五主日"] },
        { ref: "希伯來書 9:11-15", targets: ["預苦期第五主日"] },
        { ref: "腓立比書 2:5-11", targets: ["棕枝主日"] },
        { ref: "哥林多前書 11:23-32", targets: ["主立聖餐日"] },
        { ref: "約翰福音 13:1-15", targets: ["主立聖餐日"] },
        { ref: "馬可福音 16:1-8", targets: ["復活節"] },
        { ref: "哥林多前書 5:6-8", targets: ["復活節"] },
        { ref: "路加福音 24:13-35", targets: ["復活節黃昏"] },
        { ref: "約翰福音 20:19-31", targets: ["復活期第二主日"] },
        { ref: "約翰一書 5:4-12", targets: ["復活期第二主日"] },
        { ref: "約翰福音 10:11-16", targets: ["復活期第三主日"] },
        { ref: "彼得前書 2:21-25", targets: ["復活期第三主日"] },
        { ref: "約翰福音 16:16-23", targets: ["復活期第四主日"] },
        { ref: "彼得前書 2:11-20", targets: ["復活期第四主日"] },
        { ref: "約翰福音 16:5-15", targets: ["復活期第五主日"] },
        { ref: "雅各書 1:17-21", targets: ["復活期第五主日"] },
        { ref: "約翰福音 16:23-30", targets: ["復活期第六主日"] },
        { ref: "雅各書 1:22-27", targets: ["復活期第六主日"] },
        { ref: "馬可福音 16:14-20", targets: ["基督升天日"] },
        { ref: "使徒行傳 1:1-11", targets: ["基督升天日"] },
        { ref: "約翰福音 15:26-16:4", targets: ["復活期第七主日"] },
        { ref: "彼得前書 4:7-11", targets: ["復活期第七主日"] },
        { ref: "約翰福音 14:23-31", targets: ["聖靈降臨主日"] },
        { ref: "使徒行傳 2:1-13", targets: ["聖靈降臨主日"] },
        { ref: "約翰福音 3:1-15", targets: ["三一主日"] },
        { ref: "羅馬書 11:33-36", targets: ["三一主日"] }
    ];

    // 將書卷簡稱轉換為標準和合本全名
    static normalizeBook(rawBook) {
        const clean = (rawBook || "").trim();
        return this.BOOK_ALIASES[clean] || clean;
    }

    // 解析經文範圍字串，例如 "馬太福音 21:1-9" 或 "太21:1-9" -> { book: "馬太福音", chapter: 21, vStart: 1, vEnd: 9 }
    static parseScriptureRefs(text) {
        if (!text) return [];
        const cleanText = String(text).replace(/<[^>]+>/g, " ");
        const results = [];
        const regex = /([一-龥]+)\s*(\d+)(?::(\d+)(?:\s*[-–—~]\s*(\d+))?)?/g;
        let m;
        // 逐一擷取字串中出現的所有書卷與章節區間
        while ((m = regex.exec(cleanText)) !== null) {
            const book = this.normalizeBook(m[1]);
            const chapter = parseInt(m[2], 10);
            const vStart = m[3] ? parseInt(m[3], 10) : 1;
            const vEnd = m[4] ? parseInt(m[4], 10) : (m[3] ? vStart : 999);
            results.push({ book, chapter, vStart, vEnd });
        }
        return results;
    }

    // 判斷兩段經文是否屬於同一書卷、同一章且節次範圍有交集
    static refsOverlap(refA, refB) {
        if (refA.book !== refB.book || refA.chapter !== refB.chapter) return false;
        return Math.max(refA.vStart, refB.vStart) <= Math.min(refA.vEnd, refB.vEnd);
    }

    // 將 YYYY/M/D 或 YYYY-M-D 日期字串正規化為 YYYY-MM-DD 格式
    static normalizeDateStr(raw) {
        const m = String(raw || "").trim().match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
        if (!m) return null;
        return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    }

    // 將使用者輸入的任何 Google Sheet 網址轉換為可直接 fetch 的端點
    static resolveFetchConfig(rawUrl) {
        const url = (rawUrl || "").trim();
        if (!url) return null;

        // 1. 已發佈的 CSV 連結 (e.g. .../pub?output=csv 或 .../export?format=csv)
        if (/output=csv|format=csv/i.test(url)) {
            return { type: "csv", url };
        }

        // 2. 一般 Google Sheet 網址 (e.g. https://docs.google.com/spreadsheets/d/SHEET_ID/edit#gid=0)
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

        // 3. 其他自訂 CSV / JSON 網址
        return { type: "csv", url };
    }

    // 解析 RFC 4180 標準 CSV（支援儲存格內換行與雙引號）
    static parseCSV(csvText) {
        const rows = [];
        let row = [];
        let field = "";
        let inQuotes = false;
        const text = csvText.replace(/^\uFEFF/, "");

        // 逐字掃描 CSV 內容，處理引號內逗號、雙引號跳脫與跨行欄位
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

    // 解析 Google Visualization JSON 回應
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
        // 逐列提取儲存格顯示值（優先採用格式化字串 f，次選原始值 v）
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

    // 將二維表格正規化為金句物件陣列（自動辨識標題列與欄位順序）
    static normalizeRows(rows) {
        if (!rows || rows.length === 0) return [];

        let headerIdx = -1;
        let colMap = { day: 0, scripture: 1, quote: 2, source: 3 };

        // 偵測第一列是否為標題列
        const firstRow = rows[0].map(c => c.replace(/\s+/g, ""));
        const looksLikeHeader = firstRow.some(c =>
            /節期|節日|主日|日期|經文|金句|內容|語錄|出處|備註/.test(c)
        );

        if (looksLikeHeader) {
            headerIdx = 0;
            colMap = { day: -1, scripture: -1, quote: -1, source: -1 };
            firstRow.forEach((h, idx) => {
                if (/節期|節日|主日|日期/.test(h) && colMap.day === -1) colMap.day = idx;
                else if (/經文|範圍/.test(h) && colMap.scripture === -1) colMap.scripture = idx;
                else if (/金句|內容|語錄|路德|講道/.test(h) && colMap.quote === -1) colMap.quote = idx;
                else if (/出處|備註|來源/.test(h) && colMap.source === -1) colMap.source = idx;
            });
        }

        const items = [];
        // 逐列解析試算表資料並建立標準化金句物件
        for (let i = headerIdx + 1; i < rows.length; i++) {
            const r = rows[i];
            if (!r || r.every(c => !c)) continue;

            // 支援只填 2 欄（[經文範圍, 金句內容]）或 3~4 欄（[節期節日, 經文範圍, 金句內容, 出處]）
            let dayVal = "", scriptureVal = "", quoteVal = "", sourceVal = "";
            if (headerIdx === -1 && r.length === 2) {
                scriptureVal = r[0] || "";
                quoteVal = r[1] || "";
            } else {
                dayVal = colMap.day >= 0 ? (r[colMap.day] || "") : "";
                scriptureVal = colMap.scripture >= 0 ? (r[colMap.scripture] || "") : "";
                quoteVal = colMap.quote >= 0 ? (r[colMap.quote] || "") : "";
                sourceVal = colMap.source >= 0 ? (r[colMap.source] || "") : "";
            }

            // 防呆：若使用者把經文貼在第一欄、第二欄直接貼金句（無標題列且第三欄為空）
            if (headerIdx === -1 && !quoteVal && dayVal && scriptureVal) {
                const looksLikeScripture = /^([一-龥]+)\s*\d+/.test(dayVal);
                if (looksLikeScripture) {
                    quoteVal = scriptureVal;
                    scriptureVal = dayVal;
                    dayVal = "";
                }
            }

            if (!quoteVal) continue;

            // 擷取節期欄位中可能標註的甲/乙/丙年
            let cycleFilter = "";
            if (dayVal.includes("甲年")) cycleFilter = "A";
            else if (dayVal.includes("乙年")) cycleFilter = "B";
            else if (dayVal.includes("丙年")) cycleFilter = "C";

            const cleanDayLabel = dayVal
                .replace(/[（(]?\s*[甲乙丙]年\s*[）)]?[．.・]?/g, "")
                .trim();
            const exactDate = this.normalizeDateStr(cleanDayLabel);
            const dayTags = (!exactDate && cleanDayLabel)
                ? cleanDayLabel
                    .split(/[、,，/／;|｜]+/)
                    .map(s => s.trim())
                    .filter(Boolean)
                    .map(t => this.SEASON_EN_MAP[t.toLowerCase()] || t)
                : [];

            items.push({
                rawDay: dayVal,
                cleanDay: cleanDayLabel,
                dayTags,
                exactDate,
                cycleFilter,
                scripture: scriptureVal,
                parsedRefs: this.parseScriptureRefs(scriptureVal),
                quote: quoteVal,
                source: sourceVal
            });
        }
        return items;
    }

    // 讀取並快取 Google Sheet 金句資料（優先使用記憶體與 sessionStorage 快取）
    static async loadQuotes(forceRefresh = false) {
        if (!this.SHEET_URL) return [];

        if (!forceRefresh && this._quotes) {
            return this._quotes;
        }

        const cacheKey = `luther_postil_cache_v3_${this.SHEET_URL}`;
        if (!forceRefresh) {
            try {
                const cachedRaw = sessionStorage.getItem(cacheKey);
                if (cachedRaw) {
                    const parsedCache = JSON.parse(cachedRaw);
                    if (Date.now() - parsedCache.ts < this.CACHE_TTL_MS) {
                        this._quotes = parsedCache.items;
                        return this._quotes;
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
                this._quotes = items;
                try {
                    sessionStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), items }));
                } catch (_) {}
                return items;
            } catch (err) {
                console.warn("[LutherPostil] 讀取 Google Sheet 失敗：", err);
                return this._quotes || [];
            } finally {
                this._fetchPromise = null;
            }
        })();

        return this._fetchPromise;
    }

    // 判斷某筆金句是否屬於當前渲染的這一天／主日／節日
    static matchesEvent(item, dataItem, targetDateObj) {
        const targetDateStr = targetDateObj
            ? `${targetDateObj.getFullYear()}-${String(targetDateObj.getMonth() + 1).padStart(2, '0')}-${String(targetDateObj.getDate()).padStart(2, '0')}`
            : dataItem.date;

        const cycleMap = { "甲年": "A", "乙年": "B", "丙年": "C" };
        const currentCycle = cycleMap[dataItem.cycleName] || "";

        // 1. 若金句有指定特定日期 (YYYY/MM/DD)
        if (item.exactDate) {
            return item.exactDate === targetDateStr;
        }

        // 若有指定甲/乙/丙年，先檢查年度循環是否相符
        if (item.cycleFilter && currentCycle && item.cycleFilter !== currentCycle) {
            return false;
        }

        // 2. 比對「節期節日」名稱（支援特定主日／節日名稱與八大節期名稱，「聖靈降臨期」與「常年期」互通）
        if (item.cleanDay) {
            const title = (dataItem.title || "").trim();
            const baseTitle = title.split(" (")[0].trim();
            const allSeasonNames = new Set(Object.values(this.SEASON_ZH_MAP));
            const canonSeason = (name) => (name === "聖靈降臨期" || name === "常年期") ? "常年期" : name;
            const eventSeasonZh = this.SEASON_ZH_MAP[dataItem.season] || "";
            const eventCanonSeason = canonSeason(eventSeasonZh);

            const tags = (Array.isArray(item.dayTags) && item.dayTags.length > 0)
                ? item.dayTags
                : item.cleanDay
                    .split(/[、,，/／;|｜]+/)
                    .map(s => s.trim())
                    .filter(Boolean)
                    .map(t => this.SEASON_EN_MAP[t.toLowerCase()] || t);

            for (const tag of tags) {
                if (allSeasonNames.has(tag)) {
                    if (eventCanonSeason && canonSeason(tag) === eventCanonSeason) {
                        return true;
                    }
                    continue;
                }
                if (
                    title === tag ||
                    baseTitle === tag ||
                    title.includes(tag) ||
                    (baseTitle && tag.includes(baseTitle))
                ) {
                    return true;
                }
            }
        }

        // 3. 若未填節期節日（或以經文自動對照），比對「相關經文範圍」
        if (!item.cleanDay && item.parsedRefs.length > 0) {
            // 3a. 先比對當日三代經課經文（一般、半連續式、呼應式）
            const scripts = dataItem.scriptures || {};
            const allDayLines = [
                ...(scripts.general || []),
                ...(scripts.track_semi_continuous || []),
                ...(scripts.track_complementary || [])
            ];
            const dayRefs = [];
            allDayLines.forEach(line => {
                dayRefs.push(...this.parseScriptureRefs(line));
            });

            const directScriptureMatch = item.parsedRefs.some(qRef =>
                dayRefs.some(dRef => this.refsOverlap(qRef, dRef))
            );
            if (directScriptureMatch) return true;

            // 3b. 再比對路德《教會年講道集》(Church Postil) 傳統經課對照表
            const title = (dataItem.title || "").trim();
            for (const entry of this.POSTIL_PERICOPE_MAP) {
                const entryRefs = this.parseScriptureRefs(entry.ref);
                const hitRef = item.parsedRefs.some(qRef =>
                    entryRefs.some(eRef => this.refsOverlap(qRef, eRef))
                );
                if (hitRef && entry.targets.some(t => title.includes(t))) {
                    return true;
                }
            }
        }

        // 4. 若「節期節日」與「相關經文範圍」皆留白，自動對應至常年期（聖靈降臨期）
        if (!item.cleanDay && item.parsedRefs.length === 0) {
            if (dataItem.season === "Ordinary Time" || dataItem.season === "Pentecost") {
                return true;
            }
        }

        return false;
    }

    // 依日期字串 (YYYY-MM-DD) 計算穩定雜湊值，供大量常年期／未指定節期金句每日固定抽一筆輪播
    static pickDeterministicForDate(candidates, dateStr) {
        if (!candidates || candidates.length === 0) return null;
        if (candidates.length === 1) return candidates[0];
        const key = String(dateStr || "");
        let hash = 2166136261;
        for (let i = 0; i < key.length; i++) {
            hash ^= key.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        const idx = (hash >>> 0) % candidates.length;
        return candidates[idx];
    }

    // 判斷某筆金句是否屬於「常年期（聖靈降臨期）或留白」的大節期通用池
    static isOrdinaryOrBlankPoolItem(item) {
        if (!item.cleanDay && item.parsedRefs.length === 0) return true;
        if (Array.isArray(item.dayTags) && item.dayTags.length > 0) {
            return item.dayTags.every(t => t === "常年期" || t === "聖靈降臨期");
        }
        return item.cleanDay === "常年期" || item.cleanDay === "聖靈降臨期";
    }

    // 篩選出符合指定主日／節日與日期的路德金句（特定節日／經文優先；常年期與留白池每日固定抽一筆避免洗版）
    static getQuotesForEvent(dataItem, targetDateObj) {
        if (!this._quotes || this._quotes.length === 0) return [];
        const matched = this._quotes.filter(item => this.matchesEvent(item, dataItem, targetDateObj));
        if (matched.length <= 1) return matched;

        const specificMatches = matched.filter(item => !this.isOrdinaryOrBlankPoolItem(item));
        const poolMatches = matched.filter(item => this.isOrdinaryOrBlankPoolItem(item));

        if (specificMatches.length > 0) {
            return specificMatches;
        }

        const dateStr = targetDateObj
            ? `${targetDateObj.getFullYear()}-${String(targetDateObj.getMonth() + 1).padStart(2, '0')}-${String(targetDateObj.getDate()).padStart(2, '0')}`
            : (dataItem.date || "");
        const picked = this.pickDeterministicForDate(poolMatches, dateStr);
        return picked ? [picked] : [];
    }

    // 轉義 HTML 特殊字元以防止標籤注入
    static escapeHTML(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    // 渲染主畫面「馬丁路德金句」區塊的 HTML（無配對資料時顯示預設提示）
    static renderSectionHTML(dataItem, targetDateObj) {
        const matched = this.getQuotesForEvent(dataItem, targetDateObj);
        let inner = "";

        if (matched.length === 0) {
            inner = `<div style="color:#94a3b8;">[陸續更新中...]</div>`;
        } else {
            inner = matched.map(item => {
                const quoteHTML = this.escapeHTML(item.quote).replace(/\n/g, "<br>");
                const sourceHTML = item.source
                    ? `<div style="font-size: 0.85rem; color: #64748b; margin-top: 2px;">— ${this.escapeHTML(item.source)}</div>`
                    : "";
                return `<div style="margin-bottom: 8px;">${quoteHTML}${sourceHTML}</div>`;
            }).join("");
        }

        return `<div class="section-title">馬丁路德金句</div><div class="data-list">${inner}</div>`;
    }
}
