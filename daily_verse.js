/**
 * 今日經句引擎 (Daily Verse Loader)
 * 支援直接讀取 Google Sheet（一般分享連結或發佈為 CSV 連結皆可），
 * 欄位僅需兩欄：「經句」與「節期或節日」（順序不拘，自動辨識標題列）。
 * 依當日「節日名稱」優先配對、次選「大節期」名稱，若有多筆則依日期固定抽一筆，無資料時顯示 [陸續更新中...]。
 */
class DailyVerseManager {
    // =========================================================================
    // 【唯一設定處】請將您的「每日經句」Google Sheet 網址貼在下方引號內（一般分享連結或發佈 CSV 連結皆可）
    // 提醒：Google Sheet 右上角「共用」請設為「知道連結的人均可檢視」
    // 欄位格式：兩欄分別為「經句」與「節期或節日」（例如：將臨期、聖誕節、復活期、常年期、將臨期第四主日……）
    // =========================================================================
    static SHEET_URL = "https://docs.google.com/spreadsheets/d/1Rq10UR1MbIxzyB_bJIeTse4eFYO9L-HcZ80JjAhpeG0/edit?usp=sharing";

    // 快取時間（毫秒）：預設 5 分鐘
    static CACHE_TTL_MS = 5 * 60 * 1000;
    static _verses = null;
    static _fetchPromise = null;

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

    // 將使用者輸入的任何 Google Sheet 網址轉換為可直接 fetch 的 CSV 端點
    static resolveFetchConfig(rawUrl) {
        const url = (rawUrl || "").trim();
        if (!url) return null;

        if (/output=csv|format=csv/i.test(url)) {
            return { url };
        }

        const idMatch = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
        if (idMatch) {
            const sheetId = idMatch[1];
            const gidMatch = url.match(/[#&?]gid=(\d+)/);
            const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : "";
            return {
                url: `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv${gidParam}`
            };
        }

        return { url };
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

    // 將二維表格正規化為經句陣列（自動辨識標題列與「經句／節期或節日」欄位順序）
    static normalizeRows(rows) {
        if (!rows || rows.length === 0) return [];

        let headerIdx = -1;
        let verseCol = 0;
        let tagCol = 1;

        const firstRow = rows[0].map(c => String(c || "").replace(/\s+/g, ""));
        const looksLikeHeader = firstRow.some(c =>
            /經句|經文|金句|內容|節期|節日|主日/.test(c)
        );

        if (looksLikeHeader) {
            headerIdx = 0;
            let vIdx = -1;
            let tIdx = -1;
            firstRow.forEach((h, idx) => {
                if (/節期|節日|主日/.test(h) && tIdx === -1) tIdx = idx;
                else if (/經句|經文|金句|內容/.test(h) && vIdx === -1) vIdx = idx;
            });
            if (vIdx !== -1 && tIdx !== -1) {
                verseCol = vIdx;
                tagCol = tIdx;
            } else if (tIdx === 0) {
                tagCol = 0;
                verseCol = 1;
            }
        }

        const items = [];
        for (let i = headerIdx + 1; i < rows.length; i++) {
            const r = rows[i];
            if (!r || r.every(c => !c)) continue;

            let verseVal = (r[verseCol] || "").trim();
            let tagVal = (r[tagCol] || "").trim();

            // 若無標題列且第一欄明顯是短短的節期／節日名稱、第二欄是較長經句，自動對調防呆
            if (headerIdx === -1 && verseVal && tagVal && verseVal.length <= 14 && tagVal.length > 18) {
                if (/期$|節$|主日$|日$|夜$/.test(verseVal)) {
                    const tmp = verseVal;
                    verseVal = tagVal;
                    tagVal = tmp;
                }
            }

            if (!verseVal) continue;

            let cycleFilter = "";
            if (tagVal.includes("甲年")) cycleFilter = "A";
            else if (tagVal.includes("乙年")) cycleFilter = "B";
            else if (tagVal.includes("丙年")) cycleFilter = "C";

            const cleanTag = tagVal
                .replace(/[（(]?\s*[甲乙丙]年\s*[）)]?[．.・]?/g, "")
                .trim();

            // 支援同一格以頓號、逗號、斜線填寫多個節期或節日（如「平安夜／聖誕節」）
            const tags = cleanTag
                ? cleanTag.split(/[、,，/／;|｜]+/).map(s => s.trim()).filter(Boolean)
                : [];

            const normalizedTags = tags.map(t => {
                const lower = t.toLowerCase();
                return this.SEASON_EN_MAP[lower] || t;
            });

            items.push({
                verse: verseVal,
                rawTag: tagVal,
                tags: normalizedTags,
                cycleFilter
            });
        }
        return items;
    }

    // 讀取並快取 Google Sheet 經句資料
    static async loadVerses(forceRefresh = false) {
        if (!this.SHEET_URL || !this.SHEET_URL.trim()) {
            this._verses = [];
            return [];
        }

        if (!forceRefresh && this._verses) {
            return this._verses;
        }

        const cacheKey = `daily_verse_cache_v2_${this.SHEET_URL}`;
        if (!forceRefresh) {
            try {
                const cachedRaw = sessionStorage.getItem(cacheKey);
                if (cachedRaw) {
                    const parsedCache = JSON.parse(cachedRaw);
                    if (Date.now() - parsedCache.ts < this.CACHE_TTL_MS) {
                        this._verses = parsedCache.items;
                        return this._verses;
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
                const rows = this.parseCSV(text);
                const items = this.normalizeRows(rows);
                this._verses = items;
                try {
                    sessionStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), items }));
                } catch (_) {}
                return items;
            } catch (err) {
                console.warn("[DailyVerse] 讀取 Google Sheet 失敗：", err);
                return this._verses || [];
            } finally {
                this._fetchPromise = null;
            }
        })();

        return this._fetchPromise;
    }

    // 依日期字串 (YYYY-MM-DD) 計算穩定雜湊值，使同一天在多筆符合經句中固定抽出同一筆，跨日自動輪替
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

    // 為指定日期挑選今日經句（優先配對當日特定節日／主日名稱，若無則配對所屬大節期）
    static pickVerseForDate(events, targetDateObj, seasonZh) {
        if (!this._verses || this._verses.length === 0) return null;

        const dateStr = targetDateObj
            ? `${targetDateObj.getFullYear()}-${String(targetDateObj.getMonth() + 1).padStart(2, '0')}-${String(targetDateObj.getDate()).padStart(2, '0')}`
            : "";

        const cycleMap = { "甲年": "A", "乙年": "B", "丙年": "C" };
        const firstEvt = (events && events.length > 0) ? events[0] : null;
        const currentCycle = firstEvt ? (cycleMap[firstEvt.cycleName] || "") : "";

        const eventTitles = [];
        const isExactLiturgicalDay = Boolean(
            targetDateObj &&
            typeof LectionaryEngine !== "undefined" &&
            LectionaryEngine.getLectionary &&
            LectionaryEngine.getLectionary(targetDateObj)
        );

        if (events && events.length > 0) {
            events.forEach(ev => {
                const full = String(ev.title || "").trim();
                const base = full.split(" (")[0].trim();
                if (full) eventTitles.push(full);
                if (base && base !== full) eventTitles.push(base);
            });
        }

        const resolvedSeasonZh = seasonZh ||
            (firstEvt && this.SEASON_ZH_MAP[firstEvt.season]) ||
            "";

        const allSeasonNames = new Set(Object.values(this.SEASON_ZH_MAP));
        // 「聖靈降臨期」與「常年期」皆指教會年下半年同一節期，兩者完全互通
        const canonSeason = (name) => (name === "聖靈降臨期" || name === "常年期") ? "常年期" : name;
        const resolvedCanonSeason = canonSeason(resolvedSeasonZh);

        const exactDayMatches = [];
        const sundayTitleMatches = [];
        const seasonMatches = [];
        const wildcardMatches = [];

        this._verses.forEach(item => {
            if (item.cycleFilter && currentCycle && item.cycleFilter !== currentCycle) {
                return;
            }
            // 若「節期或節日」欄位留白，自動視為「常年期（聖靈降臨期）」
            if (!item.tags || item.tags.length === 0) {
                if (resolvedCanonSeason === "常年期") {
                    seasonMatches.push(item);
                }
                return;
            }
            if (item.tags.some(t => t === "通用" || t === "全部" || t === "*")) {
                wildcardMatches.push(item);
                return;
            }

            let hitDayTitle = false;
            let hitSeason = false;

            for (const tag of item.tags) {
                if (tag === dateStr) {
                    exactDayMatches.push(item);
                    return;
                }
                if (allSeasonNames.has(tag)) {
                    if (resolvedCanonSeason && canonSeason(tag) === resolvedCanonSeason) {
                        hitSeason = true;
                    }
                    continue;
                }
                if (eventTitles.some(t => t === tag || t.includes(tag) || tag.includes(t))) {
                    hitDayTitle = true;
                } else if (resolvedSeasonZh && (resolvedSeasonZh === tag || tag === resolvedSeasonZh.replace(/期$/, ""))) {
                    hitSeason = true;
                }
            }

            if (hitDayTitle) {
                if (isExactLiturgicalDay) {
                    exactDayMatches.push(item);
                } else {
                    sundayTitleMatches.push(item);
                }
            } else if (hitSeason) {
                seasonMatches.push(item);
            }
        });

        if (exactDayMatches.length > 0) {
            return this.pickDeterministicForDate(exactDayMatches, dateStr);
        }
        if (sundayTitleMatches.length > 0) {
            return this.pickDeterministicForDate(sundayTitleMatches, dateStr);
        }
        if (seasonMatches.length > 0) {
            return this.pickDeterministicForDate(seasonMatches, dateStr);
        }
        if (wildcardMatches.length > 0) {
            return this.pickDeterministicForDate(wildcardMatches, dateStr);
        }
        return null;
    }

    static escapeHTML(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    // 渲染附加於「全年讀經」區塊末尾的「今日經句」HTML
    static renderInlineHTML(events, targetDateObj, seasonZh) {
        const picked = this.pickVerseForDate(events, targetDateObj, seasonZh);

        if (!picked || !picked.verse) {
            return `
                <div class="daily-verse-block">
                    <div class="daily-verse-header">
                        <span class="daily-verse-label">今日經句</span>
                    </div>
                    <div class="daily-verse-body" style="color:#94a3b8;">[陸續更新中...]</div>
                </div>
            `;
        }

        const verseHTML = this.escapeHTML(picked.verse).replace(/\n/g, "<br>");

        return `
            <div class="daily-verse-block">
                <div class="daily-verse-header">
                    <span class="daily-verse-label">今日經句</span>
                </div>
                <div class="daily-verse-body">${verseHTML}</div>
            </div>
        `;
    }
}
