/**
 * 聖經英文單字庫載入引擎 (Bible English Vocabulary Loader)
 * 直接讀取 Google Sheet 共用單字庫（一般分享連結或發佈為 CSV 連結皆可）。
																					  
 *
 * 試算表欄位建議順序：
 * 單字 | 詞性 | 中文解釋 | 難易度 | 英文例句 | 中文對照 | 經文出處
 * （若日後批次擴充單字時「英文例句／中文對照／經文出處」留白，前端會於顯示時按需從站內 WEB 與和合本聖經配對例句）
 */
class BibleVocabManager {
    // =========================================================================
    // 【唯一設定處】請將您的聖經英文單字庫 Google Sheet 網址貼在下方引號內（一般分享連結或發佈 CSV 連結皆可）
    // 提醒：Google Sheet 右上角「共用」請設為「知道連結的人均可檢視」
																					   
    // =========================================================================
    static SHEET_URL = "https://docs.google.com/spreadsheets/d/1gyrFL7kdKsXZlAW_K7hejp9BHd_qN5SczVXR_z4Cv9g/edit?usp=sharing";

    // 快取時間（毫秒）：預設 5 分鐘
    static CACHE_TTL_MS = 5 * 60 * 1000;
    static _vocab = null;
    static _sourceType = "sheet";
    static _fetchPromise = null;

    // 四個難易度等級定義與介面顯示名稱
    static LEVELS = [
        { key: "基礎", label: "基礎", shortLabel: "基礎" },
        { key: "中級", label: "中級", shortLabel: "中級" },
        { key: "進階", label: "進階", shortLabel: "進階" },
        { key: "聖經神學", label: "神學", shortLabel: "神學" }
    ];

																						  
																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																																															  

    // 檢查是否已設定外部 Google Sheet 網址
    static hasSheetUrl() {
        return Boolean((this.SHEET_URL || "").trim());
    }

    // 取得目前載入的資料來源類型（"sheet" 或 "error"）
    static getSourceType() {
        return this._sourceType;
    }

    // 將試算表中的難易度文字正規化為四種標準等級鍵值之一
    static normalizeLevel(rawLevel) {
        const s = String(rawLevel || "").trim().toUpperCase();
        if (!s) return "中級";
        if (/聖經|神學|專有|THEOLOG|BIBL/.test(s)) return "聖經神學";
        if (/基礎|初級|簡易|入門|A1|A2|BASIC/.test(s)) return "基礎";
        if (/進階|高級|優級|C1|C2|ADV/.test(s)) return "進階";
        if (/中級|中高級|B1|B2|INTER/.test(s)) return "中級";
        return "中級";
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
        const text = String(csvText || "").replace(/^\uFEFF/, "");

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

    // 將二維陣列正規化為單字物件清單（自動辨識標題列欄位並依單字不分大小寫去重）
    static normalizeRows(rows) {
        if (!rows || rows.length === 0) return [];

        let headerIdx = -1;
        let colMap = { word: 0, pos: 1, meaning: 2, level: 3, exampleEn: 4, exampleZh: 5, ref: 6 };

        const firstRow = rows[0].map(c => String(c || "").replace(/\s+/g, "").toLowerCase());
        const looksLikeHeader = firstRow.some(c =>
            /單字|word|詞性|pos|中文|解釋|意思|meaning|難易|等級|級別|level|例句|example|出處|ref/.test(c)
        );

        if (looksLikeHeader) {
            headerIdx = 0;
            colMap = { word: -1, pos: -1, meaning: -1, level: -1, exampleEn: -1, exampleZh: -1, ref: -1 };
            firstRow.forEach((h, idx) => {
                if ((/單字|英文單字|^word$/.test(h)) && colMap.word === -1) colMap.word = idx;
                else if ((/詞性|^pos$|partofspeech/.test(h)) && colMap.pos === -1) colMap.pos = idx;
                else if ((/中文解釋|解釋|詞義|意思|^meaning$/.test(h)) && colMap.meaning === -1) colMap.meaning = idx;
                else if ((/難易度|難度|等級|級別|分類|^level$/.test(h)) && colMap.level === -1) colMap.level = idx;
                else if ((/英文例句|例句|^example$|example_en/.test(h)) && colMap.exampleEn === -1) colMap.exampleEn = idx;
                else if ((/中文對照|中文例句|譯文|example_zh/.test(h)) && colMap.exampleZh === -1) colMap.exampleZh = idx;
                else if ((/經文出處|出處|來源|章節|ref|example_ref/.test(h)) && colMap.ref === -1) colMap.ref = idx;
            });
            if (colMap.word === -1) colMap.word = 0;
            if (colMap.meaning === -1) colMap.meaning = 2;
        }

        const dedupMap = new Map();

        // 逐列清洗並合併同名單字（後出現的完整資料可補齊前筆留白欄位）
        for (let i = headerIdx + 1; i < rows.length; i++) {
            const r = rows[i];
            if (!r || r.every(c => !String(c || "").trim())) continue;

            const word = colMap.word >= 0 ? String(r[colMap.word] || "").trim() : "";
            const meaning = colMap.meaning >= 0 ? String(r[colMap.meaning] || "").trim() : "";
            if (!word || !meaning) continue;

            const pos = colMap.pos >= 0 ? String(r[colMap.pos] || "").trim() : "";
            const rawLevel = colMap.level >= 0 ? String(r[colMap.level] || "").trim() : "";
            const level = this.normalizeLevel(rawLevel);
            const exampleEn = colMap.exampleEn >= 0 ? String(r[colMap.exampleEn] || "").trim() : "";
            const exampleZh = colMap.exampleZh >= 0 ? String(r[colMap.exampleZh] || "").trim() : "";
            const ref = colMap.ref >= 0 ? String(r[colMap.ref] || "").trim() : "";

            const key = word.toLowerCase();
            if (dedupMap.has(key)) {
                const prev = dedupMap.get(key);
                prev.meaning = meaning || prev.meaning;
                prev.pos = pos || prev.pos;
                if (rawLevel) prev.level = level;
                if (exampleEn) prev.exampleEn = exampleEn;
                if (exampleZh) prev.exampleZh = exampleZh;
                if (ref) prev.ref = ref;
            } else {
                dedupMap.set(key, {
                    word,
                    key,
                    pos,
                    meaning,
                    level,
                    exampleEn,
                    exampleZh,
                    ref
                });
            }
        }

        return Array.from(dedupMap.values());
    }

    // 載入並快取單字庫（僅以 Google Sheet 共用單字庫為準；若未設定或讀取失敗則回傳空陣列）
							  
														 
	 

																						   
    static async loadVocab(forceRefresh = false) {
        if (!forceRefresh && this._vocab) {
            return this._vocab;
        }

        if (!this.hasSheetUrl()) {
            this._vocab = [];
            this._sourceType = "error";
            return this._vocab;
        }

        const cacheKey = `bible_vocab_cache_v1_${this.SHEET_URL}`;
        if (!forceRefresh) {
            try {
                const cachedRaw = sessionStorage.getItem(cacheKey);
                if (cachedRaw) {
                    const parsedCache = JSON.parse(cachedRaw);
                    if (Date.now() - parsedCache.ts < this.CACHE_TTL_MS && Array.isArray(parsedCache.items) && parsedCache.items.length > 0) {
                        this._vocab = parsedCache.items;
                        this._sourceType = "sheet";
                        return this._vocab;
                    }
                }
            } catch (_) {}
        }

        if (this._fetchPromise) return this._fetchPromise;

        const cfg = this.resolveFetchConfig(this.SHEET_URL);
        if (!cfg) {
            this._vocab = [];
            this._sourceType = "error";
            return this._vocab;
        }

        this._fetchPromise = (async () => {
            try {
                const res = await fetch(cfg.url, { cache: "no-store" });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const text = await res.text();
                const rows = cfg.type === "gviz" ? this.parseGvizJSON(text) : this.parseCSV(text);
                const items = this.normalizeRows(rows);
                if (items.length === 0) throw new Error("試算表無有效單字資料");
                this._vocab = items;
                this._sourceType = "sheet";
                try {
                    sessionStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), items }));
                } catch (_) {}
                return items;
            } catch (err) {
                console.warn("[BibleVocab] 讀取 Google Sheet 失敗：", err);
                this._vocab = [];
                this._sourceType = "error";
                return this._vocab;
            } finally {
                this._fetchPromise = null;
            }
        })();

        return this._fetchPromise;
    }
}
