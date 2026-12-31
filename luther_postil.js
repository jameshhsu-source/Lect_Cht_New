/**
 * 馬丁路德講道集金句引擎 (Martin Luther's Church Postil Quote Loader)
 * 支援直接讀取 Google Sheet（一般分享連結或發佈為 CSV 連結皆可），
 * 依「節期或節日」標籤分配，一天顯示一句並平均輪替：
 * 規則：
 * 1. 特定節日當天優先顯示該節日專屬金句（一天一句，跨年不重複輪替），避開常年期／留白補充池。
 * 2. 非「常年期」之各大節期（將臨期、聖誕期、顯現期、預苦期、聖週、復活期）凡遇主日，優先分配該節期自有金句。
 * 3. 若該節期自有金句足夠分配該節期所有非節日天數，僅輪播自有金句；若不足，主日優先配置自有金句後，剩餘自有金句均勻穿插於平日，不足的平日天數由「常年期／留白」金句池以洗牌不放回方式平均補足。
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
    static _cachedQuotesRef = null;
    static _yearAnalysisCache = new Map();
    static _yearScheduleCache = new Map();

    // 大節期英文代碼與中文名稱對照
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

    static SEASON_STEM_MAP = {
        "將臨": "將臨期",
        "聖誕": "聖誕期",
        "顯現": "顯現期",
        "預苦": "預苦期",
        "復活": "復活期",
        "聖靈降臨": "常年期",
        "常年": "常年期"
    };

    static NON_ORDINARY_SEASONS = ["將臨期", "聖誕期", "顯現期", "預苦期", "聖週", "復活期"];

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

    // 解析 RFC 4180 標準 CSV（支援儲存格內換行與雙引號）
    static parseCSV(csvText) {
        const rows = [];
        let row = [];
        let field = "";
        let inQuotes = false;
        const text = String(csvText || "").replace(/^\uFEFF/, "");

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

    // 將二維表格正規化為金句陣列（自動辨識標題列與 2～4 欄格式）
    static normalizeRows(rows) {
        if (!rows || rows.length === 0) return [];

        let headerIdx = -1;
        let colMap = { tag: -1, legacyScripture: -1, quote: -1, source: -1 };

        const firstRow = rows[0].map(c => String(c || "").replace(/\s+/g, ""));
        const looksLikeHeader = firstRow.some(c =>
            /節期|節日|主日|日期|經文|範圍|金句|經句|內容|語錄|路德|講道|出處|備註|來源/.test(c)
        );

        if (looksLikeHeader) {
            headerIdx = 0;
            firstRow.forEach((h, idx) => {
                if (/節期|節日|主日|日期/.test(h) && colMap.tag === -1) colMap.tag = idx;
                else if (/金句|經句|內容|語錄|路德|講道/.test(h) && colMap.quote === -1) colMap.quote = idx;
                else if (/出處|備註|來源/.test(h) && colMap.source === -1) colMap.source = idx;
                else if (/經文|範圍/.test(h) && colMap.legacyScripture === -1) colMap.legacyScripture = idx;
            });

            if (colMap.quote === -1) {
                for (let idx = 0; idx < firstRow.length; idx++) {
                    if (idx !== colMap.tag && idx !== colMap.source && idx !== colMap.legacyScripture) {
                        colMap.quote = idx;
                        break;
                    }
                }
            }
        }

        const items = [];
        for (let i = headerIdx + 1; i < rows.length; i++) {
            const r = rows[i];
            if (!r || r.every(c => !c)) continue;

            let tagVal = "";
            let quoteVal = "";
            let sourceVal = "";

            if (headerIdx !== -1) {
                tagVal = colMap.tag >= 0 ? (r[colMap.tag] || "").trim() : "";
                quoteVal = colMap.quote >= 0 ? (r[colMap.quote] || "").trim() : "";
                sourceVal = colMap.source >= 0 ? (r[colMap.source] || "").trim() : "";
            } else if (r.length >= 3 && (r[2] || "").trim()) {
                const c0 = (r[0] || "").trim();
                const c1 = (r[1] || "").trim();
                const c2 = (r[2] || "").trim();
                // 無標題列時依字串長度辨識欄位順序
                if (c0.length > 25 && c1.length <= 20) {
                    quoteVal = c0;
                    tagVal = c1;
                    sourceVal = c2;
                } else {
                    tagVal = c0;
                    quoteVal = c2;
                    sourceVal = (r[3] || "").trim();
                }
            } else {
                quoteVal = (r[0] || "").trim();
                tagVal = (r[1] || "").trim();
                if (quoteVal && tagVal && (this.normalizeDateStr(quoteVal) || (quoteVal.length <= 14 && tagVal.length > 18 && /期$|節$|主日$|日$|夜$/.test(quoteVal)))) {
                    const tmp = quoteVal;
                    quoteVal = tagVal;
                    tagVal = tmp;
                }
            }

            if (!quoteVal) continue;

            let cycleFilter = "";
            if (tagVal.includes("甲年")) cycleFilter = "A";
            else if (tagVal.includes("乙年")) cycleFilter = "B";
            else if (tagVal.includes("丙年")) cycleFilter = "C";

            const cleanTag = tagVal
                .replace(/[（(]?\s*[甲乙丙]年\s*[）)]?[．.・]?/g, "")
                .trim();

            const rawTags = cleanTag
                ? cleanTag.split(/[、,，/／;|｜]+/).map(s => s.trim()).filter(Boolean)
                : [];

            const normalizedTags = rawTags.map(t => {
                const normDate = this.normalizeDateStr(t);
                if (normDate) return normDate;
                const lower = t.toLowerCase();
                return this.SEASON_EN_MAP[lower] || t;
            });

            items.push({
                quote: quoteVal,
                source: sourceVal,
                rawTag: tagVal,
                tags: normalizedTags,
                cycleFilter
            });
        }
        return items;
    }

    // 清空年度排程快取（於載入或更新金句陣列時自動觸發）
    static clearScheduleCache() {
        this._yearAnalysisCache.clear();
        this._yearScheduleCache.clear();
        this._cachedQuotesRef = this._quotes;
    }

    // 讀取並快取 Google Sheet 金句資料
    static async loadQuotes(forceRefresh = false) {
        if (!this.SHEET_URL || !this.SHEET_URL.trim()) {
            this._quotes = [];
            this.clearScheduleCache();
            return [];
        }

        if (!forceRefresh && this._quotes) {
            return this._quotes;
        }

        const cacheKey = `luther_postil_cache_v4_${this.SHEET_URL}`;
        if (!forceRefresh) {
            try {
                const cachedRaw = sessionStorage.getItem(cacheKey);
                if (cachedRaw) {
                    const parsedCache = JSON.parse(cachedRaw);
                    if (Date.now() - parsedCache.ts < this.CACHE_TTL_MS) {
                        this._quotes = parsedCache.items;
                        this.clearScheduleCache();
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
                this.clearScheduleCache();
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

    // 字串 32-bit FNV-1a 雜湊（供決定性洗牌種子使用）
    static hashString32(str) {
        const key = String(str || "");
        let hash = 2166136261;
        for (let i = 0; i < key.length; i++) {
            hash ^= key.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return hash >>> 0;
    }

    // 建立可重現的決定性亂數產生器 (Mulberry32)
    static createSeededRng(seed) {
        let state = seed >>> 0;
        return () => {
            state = (state + 0x6D2B79F5) >>> 0;
            let t = Math.imul(state ^ (state >>> 15), state | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // 產生指定輪次的決定性洗牌索引陣列 (Fisher-Yates Shuffle)
    static buildShuffledDeck(length, poolKey, roundIdx) {
        const deck = Array.from({ length }, (_, idx) => idx);
        const rng = this.createSeededRng(this.hashString32(`${poolKey}#r${roundIdx}`));
        for (let i = length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            const tmp = deck[i];
            deck[i] = deck[j];
            deck[j] = tmp;
        }
        return deck;
    }

    // 洗牌不放回抽籤：確保候選池內每一則金句都完整輪過一輪後才重新洗牌，且跨輪交界不連莊
    static pickShuffledWithoutReplacement(candidates, poolKey, slotIndex) {
        if (!candidates || candidates.length === 0) return null;
        const n = candidates.length;
        if (n === 1) return candidates[0];

        const safeSlot = Math.floor(Number(slotIndex) || 0);
        const roundIdx = Math.floor(safeSlot / n);
        const posInRound = ((safeSlot % n) + n) % n;
        const deck = this.buildShuffledDeck(n, poolKey, roundIdx);

        if (posInRound === 0 && n > 1) {
            const prevDeck = this.buildShuffledDeck(n, poolKey, roundIdx - 1);
            if (deck[0] === prevDeck[n - 1]) {
                const tmp = deck[0];
                deck[0] = deck[1];
                deck[1] = tmp;
            }
        }
        return candidates[deck[posInRound]];
    }

    // 依日期字串作決定性洗牌抽籤（備援用）
    static pickDeterministicForDate(candidates, dateStr) {
        const m = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (m) {
            const utcDay = Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000);
            return this.pickShuffledWithoutReplacement(candidates, "luther-date-pool", utcDay);
        }
        return this.pickShuffledWithoutReplacement(candidates, "luther-date-pool", this.hashString32(dateStr));
    }

    // 將 Date 格式化為 YYYY-MM-DD
    static formatDateKey(dt) {
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    }

    // 正規化大節期名稱（「聖靈降臨期」與「常年期」統一為「常年期」）
    static normalizeCanonSeasonName(name) {
        const s = String(name || "").trim();
        if (!s) return "";
        if (s === "聖靈降臨期" || s === "常年期") return "常年期";
        if (this.SEASON_STEM_MAP[s]) return this.SEASON_STEM_MAP[s];
        const allSeasons = new Set(Object.values(this.SEASON_ZH_MAP));
        if (allSeasons.has(s)) return s;
        return "";
    }

    // 依日期判定所屬標準大節期名稱（將臨期／聖誕期／顯現期／預苦期／聖週／復活期／常年期）
    static getCanonSeasonByDate(dt) {
        const cleanDt = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
        const y = cleanDt.getFullYear();
        const m = cleanDt.getMonth() + 1;
        const d = cleanDt.getDate();
        const anchors = LectionaryEngine.getAnchors(y);

        if (cleanDt >= anchors.advent1) {
            return (m === 12 && d >= 24) ? "聖誕期" : "將臨期";
        }
        if (m === 1 && d < 6) return "聖誕期";
        if (cleanDt < anchors.ash_wednesday) return "顯現期";
        if (cleanDt < anchors.palm_sunday) return "預苦期";
        if (cleanDt < anchors.easter) return "聖週";
        if (cleanDt < anchors.pentecost) return "復活期";
        return "常年期";
    }

    // 判斷 LectionaryEngine.identifyDay 回傳的事件是否為「一般節期編號主日」（非特定節日）
    static isRegularSeasonSundayEvent(evt) {
        if (!evt) return false;
        const season = evt[0] || "";
        const enKey = evt[1] || "";
        if (season === "Ordinary Time" && /^Proper \d+$/.test(enKey)) {
            return true;
        }
        if (/^(First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth) Sunday$/.test(enKey)) {
            // 顯現後第一主日為「耶穌受洗主日」，屬特定節日
            if (season === "Epiphany" && enKey === "First Sunday") return false;
            return true;
        }
        return false;
    }

    // 依三年循環 (A/B/C) 將金句分類為：常年期／留白共用池、各節期自有池、特定節日／日期池與萬用池
    static classifyQuotesForCycle(currentCycle) {
        const ordinaryPool = [];
        const wildcardPool = [];
        const dayTaggedItems = [];
        const dedicatedBySeason = {};
        this.NON_ORDINARY_SEASONS.forEach(s => { dedicatedBySeason[s] = []; });

        (this._quotes || []).forEach(item => {
            if (item.cycleFilter && currentCycle && item.cycleFilter !== currentCycle) {
                return;
            }
            if (!item.tags || item.tags.length === 0) {
                ordinaryPool.push(item);
                return;
            }
            if (item.tags.some(t => t === "通用" || t === "全部" || t === "*")) {
                wildcardPool.push(item);
                return;
            }

            const matchedSeasons = new Set();
            const nonSeasonTags = [];

            item.tags.forEach(tag => {
                const canon = this.normalizeCanonSeasonName(tag);
                if (canon) {
                    matchedSeasons.add(canon);
                } else {
                    nonSeasonTags.push(tag);
                }
            });

            if (matchedSeasons.has("常年期")) {
                ordinaryPool.push(item);
            }
            this.NON_ORDINARY_SEASONS.forEach(s => {
                if (matchedSeasons.has(s)) {
                    dedicatedBySeason[s].push(item);
                }
            });
            if (nonSeasonTags.length > 0) {
                dayTaggedItems.push({ item, nonSeasonTags });
            }
        });

        return { ordinaryPool, wildcardPool, dedicatedBySeason, dayTaggedItems };
    }

    // 比對指定日期當天是否具備專屬的「特定節日／主日／YYYY-MM-DD」金句
    static findExactDayMatches(dateStr, rawEvents, dayTaggedItems) {
        const directDateMatches = [];
        const titleMatches = [];

        const exactTitles = [];
        if (rawEvents && rawEvents.length > 0) {
            rawEvents.forEach(ev => {
                const full = String(ev[2] || "").trim();
                const base = full.split(" (")[0].trim();
                if (full) exactTitles.push(full);
                if (base && base !== full) exactTitles.push(base);
            });
        }

        dayTaggedItems.forEach(({ item, nonSeasonTags }) => {
            if (nonSeasonTags.includes(dateStr)) {
                directDateMatches.push(item);
                return;
            }
            if (exactTitles.length > 0 && nonSeasonTags.some(tag =>
                exactTitles.some(t => t === tag || t.includes(tag) || tag.includes(t))
            )) {
                titleMatches.push(item);
            }
        });

        if (directDateMatches.length > 0) {
            return { matches: directDateMatches, isDirectDate: true };
        }
        return { matches: titleMatches, isDirectDate: false };
    }

    // 分析單一教會年（自將臨期第一主日起至隔年將臨期前一日止）各節期的非節日天數與補充缺口數
    static analyzeLiturgicalYear(litYear) {
        if (this._cachedQuotesRef !== this._quotes) {
            this.clearScheduleCache();
        }
        if (this._yearAnalysisCache.has(litYear)) {
            return this._yearAnalysisCache.get(litYear);
        }

        const startDt = LectionaryEngine.calculateAdvent1(litYear);
        const endDt = LectionaryEngine.calculateAdvent1(litYear + 1);
        const cycle = ["A", "B", "C"][(litYear - 2025 + 300) % 3];
        const pools = this.classifyQuotesForCycle(cycle);

        const seasonDays = { "常年期": [] };
        const seasonSundays = {};
        const seasonWeekdays = {};
        this.NON_ORDINARY_SEASONS.forEach(s => {
            seasonDays[s] = [];
            seasonSundays[s] = [];
            seasonWeekdays[s] = [];
        });

        const exactDayMap = new Map();
        const unpopulatedHolyDays = new Map();

        for (let d = new Date(startDt); d < endDt; d = LectionaryEngine.addDays(d, 1)) {
            const dateStr = this.formatDateKey(d);
            const canonSeason = this.getCanonSeasonByDate(d);
            const rawEvents = LectionaryEngine.identifyDay(d) || [];
            // 若同日有多個事件（如復活節與復活節黃昏），主排程以首個主要事件比對專屬標籤
            const primaryEvents = rawEvents.length > 0 ? [rawEvents[0]] : [];
            const exactInfo = this.findExactDayMatches(dateStr, primaryEvents, pools.dayTaggedItems);

            if (exactInfo.matches.length > 0) {
                const primaryTitle = primaryEvents.length > 0
                    ? String(primaryEvents[0][2] || "").split(" (")[0].trim()
                    : dateStr;
                exactDayMap.set(dateStr, {
                    matches: exactInfo.matches,
                    isDirectDate: exactInfo.isDirectDate,
                    primaryTitle
                });
                continue;
            }

            const isHolyDay = rawEvents.some(ev => !this.isRegularSeasonSundayEvent(ev));
            // 特定節日避開常年期／留白補充池（若為其他節期內尚未填專屬金句的節日，僅退回該節期自有金句）
            if (isHolyDay && canonSeason !== "常年期") {
                unpopulatedHolyDays.set(dateStr, canonSeason);
                continue;
            }

            seasonDays[canonSeason].push(dateStr);
            if (canonSeason !== "常年期") {
                if (d.getDay() === 0) {
                    seasonSundays[canonSeason].push(dateStr);
                } else {
                    seasonWeekdays[canonSeason].push(dateStr);
                }
            }
        }

        const dedicatedSlotsUsed = {};
        let ordinarySlotsUsed = 0;

        this.NON_ORDINARY_SEASONS.forEach(s => {
            const sunCount = seasonSundays[s].length;
            const wkCount = seasonWeekdays[s].length;
            const dayCount = sunCount + wkCount;
            const ownCount = pools.dedicatedBySeason[s].length;

            if (dayCount === 0) {
                dedicatedSlotsUsed[s] = 0;
            } else if (ownCount === 0) {
                dedicatedSlotsUsed[s] = 0;
                if (pools.ordinaryPool.length > 0) {
                    ordinarySlotsUsed += dayCount;
                }
            } else if (ownCount >= dayCount) {
                // 該節期自有金句足夠涵蓋所有主日與平日：全數使用自有金句
                dedicatedSlotsUsed[s] = dayCount;
            } else {
                // 非「常年期」主日一律優先使用該節期自有金句；若自有金句超過主日數，餘額均勻穿插於平日，不足的平日由常年期／留白池補足
                const weekdayOwnCount = Math.max(0, ownCount - sunCount);
                dedicatedSlotsUsed[s] = sunCount + weekdayOwnCount;
                if (pools.ordinaryPool.length > 0) {
                    ordinarySlotsUsed += (wkCount - weekdayOwnCount);
                } else {
                    dedicatedSlotsUsed[s] = dayCount;
                }
            }
        });

        if (pools.ordinaryPool.length > 0) {
            ordinarySlotsUsed += seasonDays["常年期"].length;
        }

        const analysis = {
            litYear,
            cycle,
            pools,
            seasonDays,
            seasonSundays,
            seasonWeekdays,
            exactDayMap,
            unpopulatedHolyDays,
            dedicatedSlotsUsed,
            ordinarySlotsUsed
        };
        this._yearAnalysisCache.set(litYear, analysis);
        return analysis;
    }

    // 建立並快取指定教會年每一天的金句排程表（跨年累計槽位，確保所有金句一天一句、不重複輪播）
    static getLiturgicalYearSchedule(litYear) {
        if (this._cachedQuotesRef !== this._quotes) {
            this.clearScheduleCache();
        }
        if (this._yearScheduleCache.has(litYear)) {
            return this._yearScheduleCache.get(litYear);
        }

        const baseLitYear = 2020;
        let ordCursor = 0;
        const dedCursors = {};
        this.NON_ORDINARY_SEASONS.forEach(s => { dedCursors[s] = 0; });

        if (litYear >= baseLitYear) {
            for (let yr = baseLitYear; yr < litYear; yr++) {
                const prev = this.analyzeLiturgicalYear(yr);
                ordCursor += prev.ordinarySlotsUsed;
                this.NON_ORDINARY_SEASONS.forEach(s => {
                    dedCursors[s] += prev.dedicatedSlotsUsed[s];
                });
            }
        } else {
            for (let yr = litYear; yr < baseLitYear; yr++) {
                const prev = this.analyzeLiturgicalYear(yr);
                ordCursor -= prev.ordinarySlotsUsed;
                this.NON_ORDINARY_SEASONS.forEach(s => {
                    dedCursors[s] -= prev.dedicatedSlotsUsed[s];
                });
            }
        }

        const cur = this.analyzeLiturgicalYear(litYear);
        const { pools, seasonDays, seasonSundays, seasonWeekdays, exactDayMap, unpopulatedHolyDays } = cur;
        const schedule = new Map();

        // 1. 排定特定節日／指定日期的專屬金句（依教會年洗牌不放回輪替，一天只取一句）
        exactDayMap.forEach((info, dateStr) => {
            const poolKey = info.isDirectDate ? `luther-exact:${dateStr}` : `luther-exact:${info.primaryTitle}`;
            const slot = info.isDirectDate ? 0 : (litYear - baseLitYear);
            schedule.set(dateStr, this.pickShuffledWithoutReplacement(info.matches, poolKey, slot));
        });

        // 2. 排定尚未填專屬金句的特定節日（避開常年期／留白補充池，僅退回所屬節期自有金句）
        unpopulatedHolyDays.forEach((canonSeason, dateStr) => {
            const ownPool = pools.dedicatedBySeason[canonSeason] || [];
            if (ownPool.length > 0) {
                schedule.set(
                    dateStr,
                    this.pickShuffledWithoutReplacement(ownPool, `luther-holy-own:${canonSeason}:${dateStr.slice(5)}`, litYear - baseLitYear)
                );
            } else if (pools.wildcardPool.length > 0) {
                schedule.set(
                    dateStr,
                    this.pickShuffledWithoutReplacement(pools.wildcardPool, "luther-wildcard:*", this.hashString32(dateStr))
                );
            } else {
                schedule.set(dateStr, null);
            }
        });

        // 3. 排定六個非「常年期」節期的主日與平日（主日優先配置該節期自有金句；平日於自有金句不足時與常年期／留白池均勻穿插補足）
        this.NON_ORDINARY_SEASONS.forEach(s => {
            const sundays = seasonSundays[s];
            const weekdays = seasonWeekdays[s];
            const S = sundays.length;
            const W = weekdays.length;
            const D = S + W;
            if (D === 0) return;

            const ownPool = pools.dedicatedBySeason[s];
            const M = ownPool.length;
            let sDedCursor = dedCursors[s];

            if (M === 0) {
                const allDays = seasonDays[s];
                if (pools.ordinaryPool.length > 0) {
                    for (let k = 0; k < allDays.length; k++) {
                        schedule.set(allDays[k], this.pickShuffledWithoutReplacement(pools.ordinaryPool, "luther-season:常年期", ordCursor++));
                    }
                } else if (pools.wildcardPool.length > 0) {
                    for (let k = 0; k < allDays.length; k++) {
                        schedule.set(allDays[k], this.pickShuffledWithoutReplacement(pools.wildcardPool, "luther-wildcard:*", this.hashString32(allDays[k])));
                    }
                }
                return;
            }

            // 3a. 該節期所有主日一律優先使用該節期自有金句
            for (let k = 0; k < S; k++) {
                schedule.set(sundays[k], this.pickShuffledWithoutReplacement(ownPool, `luther-season:${s}`, sDedCursor++));
            }

            if (W === 0) return;

            // 3b. 該節期平日：計算扣除主日後剩餘可分配的自有金句數
            const remOwn = Math.max(0, M - S);
            if (remOwn >= W || pools.ordinaryPool.length === 0) {
                for (let k = 0; k < W; k++) {
                    schedule.set(weekdays[k], this.pickShuffledWithoutReplacement(ownPool, `luther-season:${s}`, sDedCursor++));
                }
            } else if (remOwn === 0) {
                for (let k = 0; k < W; k++) {
                    schedule.set(weekdays[k], this.pickShuffledWithoutReplacement(pools.ordinaryPool, "luther-season:常年期", ordCursor++));
                }
            } else {
                // Bresenham 均勻間隔配置：在 W 個平日中挑出均勻分佈的 remOwn 天放剩餘自有金句，其餘平日由常年期／留白池補足
                const phase = this.hashString32(`luther#${s}#wkphase#${litYear}`) % W;
                for (let k = 0; k < W; k++) {
                    const isOwnSlot = Math.floor(((k + 1) * remOwn + phase) / W) > Math.floor((k * remOwn + phase) / W);
                    if (isOwnSlot) {
                        schedule.set(weekdays[k], this.pickShuffledWithoutReplacement(ownPool, `luther-season:${s}`, sDedCursor++));
                    } else {
                        schedule.set(weekdays[k], this.pickShuffledWithoutReplacement(pools.ordinaryPool, "luther-season:常年期", ordCursor++));
                    }
                }
            }
        });

        // 4. 排定常年期（聖靈降臨期）所有非節日天數，接續同一組常年期／留白游標發牌
        const ordDays = seasonDays["常年期"];
        if (pools.ordinaryPool.length > 0) {
            for (let k = 0; k < ordDays.length; k++) {
                schedule.set(ordDays[k], this.pickShuffledWithoutReplacement(pools.ordinaryPool, "luther-season:常年期", ordCursor++));
            }
        } else if (pools.wildcardPool.length > 0) {
            for (let k = 0; k < ordDays.length; k++) {
                schedule.set(ordDays[k], this.pickShuffledWithoutReplacement(pools.wildcardPool, "luther-wildcard:*", this.hashString32(ordDays[k])));
            }
        }

        this._yearScheduleCache.set(litYear, schedule);
        return schedule;
    }

    // 為指定日期挑選單一馬丁路德金句（一天只回傳一句）
    static pickQuoteForDate(dataItem, targetDateObj) {
        if (!this._quotes || this._quotes.length === 0) return null;

        let resolvedDt = targetDateObj;
        if (!resolvedDt && dataItem && dataItem.date) {
            const norm = this.normalizeDateStr(dataItem.date);
            if (norm) {
                const parts = norm.split("-").map(Number);
                resolvedDt = new Date(parts[0], parts[1] - 1, parts[2]);
            }
        }
        if (!resolvedDt) return null;

        const cleanDt = new Date(resolvedDt.getFullYear(), resolvedDt.getMonth(), resolvedDt.getDate());
        const dateStr = this.formatDateKey(cleanDt);

        if (typeof LectionaryEngine !== "undefined" && LectionaryEngine.calculateAdvent1 && LectionaryEngine.getAnchors) {
            const advent1 = LectionaryEngine.calculateAdvent1(cleanDt.getFullYear());
            const litYear = cleanDt < advent1 ? cleanDt.getFullYear() - 1 : cleanDt.getFullYear();
            const schedule = this.getLiturgicalYearSchedule(litYear);
            const primaryPicked = schedule.has(dateStr) ? (schedule.get(dateStr) || null) : null;

            // 若同日有第二個事件區塊（例如復活節黃昏），優先找該次要事件專屬標籤金句，否則錯開抽取一筆避免同頁重複
            const rawEvents = LectionaryEngine.identifyDay(cleanDt) || [];
            if (rawEvents.length > 1 && dataItem && dataItem.title && String(rawEvents[0][2] || "").trim() !== String(dataItem.title).trim()) {
                const cur = this.analyzeLiturgicalYear(litYear);
                const secTitle = String(dataItem.title).split(" (")[0].trim();
                const secExact = this.findExactDayMatches(dateStr, [[dataItem.season || "", "", dataItem.title]], cur.pools.dayTaggedItems);
                if (secExact.matches.length > 0 && !secExact.isDirectDate) {
                    const cand = this.pickShuffledWithoutReplacement(secExact.matches, `luther-exact:${secTitle}`, litYear - 2020);
                    if (cand !== primaryPicked || secExact.matches.length === 1) return cand;
                    return this.pickShuffledWithoutReplacement(secExact.matches, `luther-exact:${secTitle}`, litYear - 2020 + 1);
                }
                const canonSeason = this.getCanonSeasonByDate(cleanDt);
                const fallbackPool = (canonSeason !== "常年期" && cur.pools.dedicatedBySeason[canonSeason] && cur.pools.dedicatedBySeason[canonSeason].length > 0)
                    ? cur.pools.dedicatedBySeason[canonSeason]
                    : cur.pools.ordinaryPool;
                if (fallbackPool && fallbackPool.length > 0) {
                    const cand = this.pickShuffledWithoutReplacement(fallbackPool, `luther-sec:${secTitle}`, litYear - 2020);
                    if (cand !== primaryPicked || fallbackPool.length === 1) return cand;
                    return this.pickShuffledWithoutReplacement(fallbackPool, `luther-sec:${secTitle}`, litYear - 2020 + 1);
                }
            }

            return primaryPicked;
        }

        // 備援路徑（當 LectionaryEngine 未載入時）
        const resolvedSeasonZh = (dataItem && this.SEASON_ZH_MAP[dataItem.season]) || "常年期";
        const canonSeason = this.normalizeCanonSeasonName(resolvedSeasonZh) || "常年期";
        const pools = this.classifyQuotesForCycle("");
        const pool = canonSeason === "常年期"
            ? pools.ordinaryPool
            : ((pools.dedicatedBySeason[canonSeason] && pools.dedicatedBySeason[canonSeason].length > 0)
                ? pools.dedicatedBySeason[canonSeason]
                : pools.ordinaryPool);
        return this.pickDeterministicForDate(pool, dateStr);
    }

    // 取得當日金句陣列（最多一筆）
    static getQuotesForEvent(dataItem, targetDateObj) {
        const picked = this.pickQuoteForDate(dataItem, targetDateObj);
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

    static escapeAttrMultiline(str) {
        return this.escapeHTML(String(str || "").replace(/\r\n?/g, "\n")).replace(/\n/g, "&#10;");
    }

    // 渲染主畫面「馬丁路德金句」區塊的 HTML（無配對資料時顯示預設提示）
    static renderSectionHTML(dataItem, targetDateObj) {
        const matched = this.getQuotesForEvent(dataItem, targetDateObj);
        let inner = "";
        let copyBtnHTML = "";

        if (matched.length === 0) {
            inner = `<div style="color:#94a3b8;">[陸續更新中...]</div>`;
        } else {
            const copyBlocks = [];
            inner = matched.map(item => {
                const cleanQuote = String(item.quote || "").replace(/\r\n?/g, "\n").trim();
                const cleanSource = item.source
                    ? String(item.source).replace(/\r\n?/g, " ").replace(/\s+/g, " ").trim()
                    : "";
                copyBlocks.push(cleanSource ? `${cleanQuote}\n— ${cleanSource}` : cleanQuote);
                const quoteHTML = this.escapeHTML(cleanQuote).replace(/\n/g, "<br>");
                const sourceHTML = cleanSource
                    ? `<div style="font-size: 0.98rem; color: #64748b; margin-top: 4px;">— ${this.escapeHTML(cleanSource)}</div>`
                    : "";
                return `<div style="margin-bottom: 8px;">${quoteHTML}${sourceHTML}</div>`;
            }).join("");
            const copyAttr = this.escapeAttrMultiline(copyBlocks.join("\n\n"));
            copyBtnHTML = `<button type="button" class="inline-copy-btn" data-default-label="複製金句" data-copy-text="${copyAttr}" onmousedown="event.preventDefault()" onclick="copyInlineTextBtn(this)" title="複製馬丁路德金句">複製金句</button>`;
        }

        const titleHTML = copyBtnHTML
            ? `<div class="section-title section-title-tts"><span>馬丁路德金句</span>${copyBtnHTML}</div>`
            : `<div class="section-title">馬丁路德金句</div>`;

        return `${titleHTML}<div class="data-list">${inner}</div>`;
    }
}