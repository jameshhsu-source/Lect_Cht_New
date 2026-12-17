/**
 * 三代經課核心曆法與經文引擎 (Revised Common Lectionary Engine)
 * 負責計算教會年節期錨點、三年循環（甲／乙／丙年）、每日節期與聖日判定、
 * 站內和合本經文索引查詢，以及外部信望愛／思高本經文連結轉換。
 */
class LectionaryEngine {
    static STORAGE_KEY_MULTI_VER = "lect_fhl_multi_version";
    static _multiVersionMem = false;

    // 讀取外部多譯本並列開關狀態（優先讀取 localStorage，失敗時退回記憶體狀態）
    static isMultiVersionEnabled() {
        try {
            if (typeof localStorage !== "undefined") {
                return localStorage.getItem(this.STORAGE_KEY_MULTI_VER) === "1";
            }
        } catch (e) {}
        return this._multiVersionMem;
    }

    // 更新並保存外部多譯本並列開關狀態
    static setMultiVersionEnabled(enabled) {
        const flag = Boolean(enabled);
        this._multiVersionMem = flag;
        try {
            if (typeof localStorage !== "undefined") {
                localStorage.setItem(this.STORAGE_KEY_MULTI_VER, flag ? "1" : "0");
            }
        } catch (e) {}
        return flag;
    }

    // 回傳加減指定天數後的新 Date 物件（不修改原物件）
    static addDays(dateObj, days) {
        let d = new Date(dateObj.valueOf());
        d.setDate(d.getDate() + days);
        return d;
    }

    // 判斷兩個 Date 物件是否為同一曆日（忽略時分秒）
    static isSameDay(d1, d2) {
        return d1.getFullYear() === d2.getFullYear() && 
               d1.getMonth() === d2.getMonth() && 
               d1.getDate() === d2.getDate();
    }

    // 以 UTC 午夜為基準計算 d1 至 d2 相差的天數（避免日光節約時間誤差）
    static diffDays(d1, d2) {
        const utc1 = Date.UTC(d1.getFullYear(), d1.getMonth(), d1.getDate());
        const utc2 = Date.UTC(d2.getFullYear(), d2.getMonth(), d2.getDate());
        return Math.floor((utc2 - utc1) / (1000 * 60 * 60 * 24));
    }

    // 使用匿名格里曆演算法（Meeus/Jones/Butcher）計算指定西元年的復活節主日日期
    static calculateEaster(year) {
        const a = year % 19, b = Math.floor(year / 100), c = year % 100;
        const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
        const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
        const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
        const m = Math.floor((a + 11 * h + 22 * l) / 451);
        const month = Math.floor((h + l - 7 * m + 114) / 31);
        const day = ((h + l - 7 * m + 114) % 31) + 1;
        return new Date(year, month - 1, day);
    }

    // 計算將臨期第一主日（11/27 至 12/3 之間的星期日，即聖誕節前第四個主日）
    static calculateAdvent1(year) {
        for (let day = 27; day <= 33; day++) {
            const d = new Date(year, day <= 30 ? 10 : 11, day <= 30 ? day : day - 30);
            if (d.getDay() === 0) return d;
        }
    }

    // 取得指定西元年所有教會年關鍵節日日期錨點
    static getAnchors(year) {
        const easter = this.calculateEaster(year);
        const advent1 = this.calculateAdvent1(year);
        return {
            easter: easter,
            advent1: advent1,
            epiphany: new Date(year, 0, 6),
            ash_wednesday: this.addDays(easter, -46),
            palm_sunday: this.addDays(easter, -7),
            ascension: this.addDays(easter, 39),
            pentecost: this.addDays(easter, 49),
            trinity: this.addDays(easter, 56),
            christ_the_king: this.addDays(advent1, -7)
        };
    }

    // 依將臨期第一主日為教會年分界，計算指定日期所屬的三年經課循環（A=甲年、B=乙年、C=丙年）
    static getCycle(dt) {
        const advent1 = this.calculateAdvent1(dt.getFullYear());
        const litYear = dt < advent1 ? dt.getFullYear() - 1 : dt.getFullYear();
        return ["A", "B", "C"][(litYear - 2025 + 300) % 3]; 
    }

    // 依節期與特定聖日回傳對應的禮儀代表色名稱
    static getLiturgicalColor(season, sunday) {
        if (season === "Advent") return "藍色";
        if (season === "Christmas") return "白色";
        if (season === "Epiphany") {
            if (["Epiphany", "First Sunday", "Transfiguration", "Presentation"].includes(sunday)) return "白色";
            return "綠色";
        }
        if (season === "Lent") {
            if (sunday === "Annunciation") return "白色";
            return "紫色";
        }
        if (season === "Holy Week") {
            if (sunday === "Good Friday") return "黑色";
            return "紅色";
        }
        if (season === "Easter") return "白色";
        if (["Pentecost", "Ordinary Time"].includes(season)) {
            if (["Pentecost Sunday", "Holy Cross"].includes(sunday)) return "紅色";
            if (["Trinity Sunday", "Christ the King", "All Saints"].includes(sunday)) return "白色";
            return "綠色";
        }
        return "";
    }

    // 和合本中文書卷全名與簡稱對照表（供站內 bible.js 索引與信望愛網址共用）
    static FHL_BOOK_MAP = {
        "創世記": "創", "出埃及記": "出", "利未記": "利", "民數記": "民", "申命記": "申",
        "約書亞記": "書", "士師記": "士", "路得記": "得", "撒母耳記上": "撒上", "撒母耳記下": "撒下",
        "列王紀上": "王上", "列王紀下": "王下", "歷代志上": "代上", "歷代志下": "代下",
        "以斯拉記": "拉", "尼希米記": "尼", "以斯帖記": "斯", "約伯記": "伯", "詩篇": "詩",
        "箴言": "箴", "傳道書": "傳", "雅歌": "歌", "以賽亞書": "賽", "耶利米書": "耶",
        "耶利米哀歌": "哀", "以西結書": "結", "但以理書": "但", "何西阿書": "何", "約珥書": "珥",
        "阿摩司書": "摩", "俄巴底亞書": "俄", "約拿書": "拿", "彌迦書": "彌", "那鴻書": "鴻",
        "哈巴谷書": "哈", "西番雅書": "番", "哈該書": "該", "撒迦利亞書": "亞", "瑪拉基書": "瑪",
        "馬太福音": "太", "馬可福音": "可", "路加福音": "路", "約翰福音": "約", "使徒行傳": "徒",
        "羅馬書": "羅", "哥林多前書": "林前", "哥林多後書": "林後", "加拉太書": "加", "以弗所書": "弗",
        "腓立比書": "腓", "歌羅西書": "西", "帖撒羅尼迦前書": "帖前", "帖撒羅尼迦後書": "帖後",
        "提摩太前書": "提前", "提摩太後書": "提後", "提多書": "多", "腓利門書": "門",
        "希伯來書": "來", "雅各書": "雅", "彼得前書": "彼前", "彼得後書": "彼後",
        "約翰一書": "約一", "約翰二書": "約二", "約翰三書": "約三", "猶大書": "猶", "啟示錄": "啟",
        "所羅門智訓": "智", "所羅門智慧書": "智", "便西拉智訓": "德", "巴錄書": "巴",
        "多比傳": "多比", "猶滴傳": "猶滴", "馬加比一書": "加一", "馬加比二書": "加二"
    };

    static APOCRYPHA_BOOK_SET = new Set([
        "所羅門智訓", "所羅門智慧書", "便西拉智訓", "巴錄書",
        "多比傳", "猶滴傳", "馬加比一書", "馬加比二書"
    ]);

    static _apocryphaLoadPromise = null;

    // 按需動態載入站內次經資料檔 apocrypha_bible.js
    static ensureApocryphaLoaded() {
        if (typeof window !== "undefined" && window.APOCRYPHA_BIBLE_DATA && typeof window.APOCRYPHA_BIBLE_DATA === "object") {
            return Promise.resolve(window.APOCRYPHA_BIBLE_DATA);
        }
        if (this._apocryphaLoadPromise) return this._apocryphaLoadPromise;
        if (typeof document === "undefined") return Promise.resolve(null);

        this._apocryphaLoadPromise = new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = "apocrypha_bible.js";
            script.async = true;
            script.onload = () => {
                if (window.APOCRYPHA_BIBLE_DATA && typeof window.APOCRYPHA_BIBLE_DATA === "object") {
                    resolve(window.APOCRYPHA_BIBLE_DATA);
                } else {
                    this._apocryphaLoadPromise = null;
                    reject(new Error("apocrypha_bible.js 未定義 APOCRYPHA_BIBLE_DATA"));
                }
            };
            script.onerror = () => {
                this._apocryphaLoadPromise = null;
                if (script.parentNode) script.parentNode.removeChild(script);
                reject(new Error("無法載入 apocrypha_bible.js"));
            };
            document.head.appendChild(script);
        });

        return this._apocryphaLoadPromise;
    }

    // 聖經中僅有單一章的書卷集合（解析不帶章號的數字時直接視為第 1 章的節次）
    static SINGLE_CHAPTER_BOOKS = new Set(["俄巴底亞書", "腓利門書", "約翰二書", "約翰三書", "猶大書"]);

    // 正規化並合併重疊的節次範圍字串（例如將相鄰或重疊區間收斂為 "1-5,8"）
    static normalizeFhlSec(rawSec) {
        const parts = String(rawSec || "").split(",").map(p => p.trim()).filter(Boolean);
        const ranges = [];
        parts.forEach(p => {
            const nums = p.match(/\d+/g);
            if (!nums) return;
            const s = parseInt(nums[0], 10);
            const e = nums.length > 1 ? parseInt(nums[1], 10) : s;
            if (ranges.length > 0 && s <= ranges[ranges.length - 1][1]) {
                ranges[ranges.length - 1][1] = Math.max(ranges[ranges.length - 1][1], e);
            } else {
                ranges.push([s, e]);
            }
        });
        return ranges.map(([s, e]) => (s !== e ? `${s}-${e}` : `${s}`)).join(",");
    }

    // 產生信望愛多譯本並列閱讀網址（支援單章節次與跨章範圍）
    static buildFhlMultiVerUrl(book, chap1, sec1 = "", chap2 = "", sec2 = "") {
        const abbr = encodeURIComponent(this.FHL_BOOK_MAP[book] || book);
        let url = `https://bible.fhl.net/new/read.php?VERSION1=unv&VERSION2=esv&VERSION3=csb&strongflag=0&SSS=0&TABFLAG=0&chineses=${abbr}&chap=${chap1}`;
        if (chap2 && sec2) {
            const s1 = (String(sec1).match(/\d+/) || ["1"])[0];
            const s2 = (String(sec2).match(/\d+/) || ["1"])[0];
            return `${url}&sec=${s1}&chap2=${chap2}&sec2=${s2}`;
        }
        if (sec1) {
            const cleanSec = this.normalizeFhlSec(sec1);
            if (cleanSec) return `${url}&sec=${cleanSec}`;
        }
        return url;
    }

    // 將經文參照表達式解析並組裝為信望愛 RWD 閱讀器網址
    static buildFhlRwdUrl(book, expr) {
        const abbr = this.FHL_BOOK_MAP[book] || book;
        const encAbbr = encodeURIComponent(abbr);
        const isSingleChap = this.SINGLE_CHAPTER_BOOKS.has(book);

        const units = [];
        const semiParts = String(expr || "").split(/\s*;\s*/).filter(Boolean);
        let currChap = null;
        let lastMode = null;

        // 先依分號切分獨立段落，再依逗號逐段解析五種章節格式
        semiParts.forEach((semi, sIdx) => {
            if (sIdx > 0 && lastMode === "chapter") {
                currChap = null;
            }

            const commaParts = semi.split(/\s*,\s*/).filter(Boolean);
            commaParts.forEach(rawPart => {
                const cleaned = rawPart.replace(/[()\[\]]/g, "").trim();
                if (!cleaned) return;

                let m;

                // 格式 1：跨章起訖（如 1:10-2:5）
                if ((m = cleaned.match(/^(\d+):\s*(\d+)[a-zA-Z]?\s*-\s*(\d+):\s*(\d+)[a-zA-Z]?$/))) {
                    const c1 = parseInt(m[1], 10), s1 = parseInt(m[2], 10);
                    const c2 = parseInt(m[3], 10), s2 = parseInt(m[4], 10);
                    if (c1 === c2) {
                        units.push({ type: "sec", chap: c1, start: s1, end: s2 });
                    } else {
                        units.push({ type: "cross", c1, s1, c2, s2 });
                    }
                    currChap = c2;
                    lastMode = "verse";
                    return;
                }

                // 格式 2：承接前章節次並跨至新章（如 15-16:4）
                if (currChap !== null && (m = cleaned.match(/^(\d+)[a-zA-Z]?\s*-\s*(\d+):\s*(\d+)[a-zA-Z]?$/))) {
                    const c1 = currChap, s1 = parseInt(m[1], 10);
                    const c2 = parseInt(m[2], 10), s2 = parseInt(m[3], 10);
                    if (c1 === c2) {
                        units.push({ type: "sec", chap: c1, start: s1, end: s2 });
                    } else {
                        units.push({ type: "cross", c1, s1, c2, s2 });
                    }
                    currChap = c2;
                    lastMode = "verse";
                    return;
                }

                // 格式 3：同章單節或節次區間（如 85:1-2 或 3:16）
                if ((m = cleaned.match(/^(\d+):\s*(\d+)[a-zA-Z]?(?:\s*-\s*(\d+)[a-zA-Z]?)?$/))) {
                    const chap = parseInt(m[1], 10);
                    const s1 = parseInt(m[2], 10);
                    const s2 = m[3] ? parseInt(m[3], 10) : s1;
                    units.push({ type: "sec", chap, start: s1, end: s2 });
                    currChap = chap;
                    lastMode = "verse";
                    return;
                }

                // 格式 4：純數字區間（依單章書卷或前文脈絡判定為節次區間或連續整章區間）
                if ((m = cleaned.match(/^(\d+)[a-zA-Z]?\s*-\s*(\d+)[a-zA-Z]?$/))) {
                    const n1 = parseInt(m[1], 10), n2 = parseInt(m[2], 10);
                    if (isSingleChap && currChap === null) {
                        currChap = 1;
                        lastMode = "verse";
                        units.push({ type: "sec", chap: 1, start: n1, end: n2 });
                    } else if (currChap !== null && lastMode === "verse") {
                        units.push({ type: "sec", chap: currChap, start: n1, end: n2 });
                    } else {
                        const startChap = Math.min(n1, n2), endChap = Math.max(n1, n2);
                        units.push({ type: "chap_range", c1: startChap, c2: endChap });
                        currChap = endChap;
                        lastMode = "chapter";
                    }
                    return;
                }

                // 格式 5：單一數字（依單章書卷或前文脈絡判定為單節或整章）
                if ((m = cleaned.match(/^(\d+)[a-zA-Z]?$/))) {
                    const num = parseInt(m[1], 10);
                    if (currChap !== null && lastMode === "verse") {
                        units.push({ type: "sec", chap: currChap, start: num, end: num });
                    } else if (isSingleChap) {
                        currChap = 1;
                        if (num === 1) {
                            lastMode = "chapter";
                            units.push({ type: "chap", chap: 1 });
                        } else {
                            lastMode = "verse";
                            units.push({ type: "sec", chap: 1, start: num, end: num });
                        }
                    } else {
                        currChap = num;
                        lastMode = "chapter";
                        units.push({ type: "chap", chap: num });
                    }
                }
            });
        });

        // 合併同一章內相鄰或重疊的節次區間
        const merged = [];
        units.forEach(u => {
            if (u.type === "sec") {
                const s = Math.min(u.start, u.end);
                const e = Math.max(u.start, u.end);
                const prev = merged.length > 0 ? merged[merged.length - 1] : null;
                if (prev && prev.type === "sec" && prev.chap === u.chap && s <= prev.end + 1) {
                    prev.end = Math.max(prev.end, e);
                } else {
                    merged.push({ type: "sec", chap: u.chap, start: s, end: e });
                }
            } else {
                merged.push(u);
            }
        });
																				  
  

        if (merged.length === 0) {

            return `https://bible.fhl.net/NNUI/_rwd/#/bible/${encAbbr}1`;

   
   
 
   
 
  
 
        }

        const tokens = merged.map(u => {
            if (u.type === "cross") {
                return `${encAbbr}${u.c1}:${u.s1}-${u.c2}:${u.s2}`;
            }
            if (u.type === "chap_range") {
                return u.c1 === u.c2 ? `${encAbbr}${u.c1}` : `${encAbbr}${u.c1}-${u.c2}`;
            }
            if (u.type === "chap") {
                return `${encAbbr}${u.chap}`;
            }
            return u.start === u.end
                ? `${encAbbr}${u.chap}:${u.start}`
                : `${encAbbr}${u.chap}:${u.start}-${u.end}`;
        });

        return `https://bible.fhl.net/NNUI/_rwd/#/bible/${tokens.join(".")}`;
    }

    // 將經文文字包裝為滑鼠移入變色的外部連結標籤
    static wrapScriptureAnchor(url, label, suffix = "") {
        return `<a href="${url}" target="_blank" style="color: inherit; text-decoration: none;" onmouseover="this.style.color='#2563eb'" onmouseout="this.style.color='inherit'">${label}</a>${suffix}`;
    }

    static _bibleIndex = null;
    static _bibleLoadPromise = null;

    // 將 bible.js 的原始經文陣列建立為「書卷簡稱 -> 章 -> 節」三層雜湊索引
    static buildBibleIndex(arr) {
        const index = {};
        const re = /^([^\d:]+)(\d+):(\d+)\s/;
        // 逐行解析經文出處與全書順序編號 seq（供後續判斷跳節與去重）
        for (let i = 0; i < arr.length; i++) {
            const line = arr[i];
            const m = re.exec(line);
            if (!m) continue;
            const abbr = m[1], chap = m[2], vNum = parseInt(m[3], 10);
            if (!index[abbr]) index[abbr] = {};
            if (!index[abbr][chap]) index[abbr][chap] = {};
            index[abbr][chap][vNum] = { seq: i, raw: line };
        }
        return index;
    }

    // 確保站內和合本 bible.js 已動態載入並完成索引建立（僅於首次需要時載入一次）
    static ensureBibleLoaded() {
        if (this._bibleIndex) return Promise.resolve(this._bibleIndex);
        if (typeof window !== "undefined" && Array.isArray(window.profiles) && window.profiles.length > 0) {
            this._bibleIndex = this.buildBibleIndex(window.profiles);
            try { window.profiles = null; } catch (e) {}
            return Promise.resolve(this._bibleIndex);
        }
        if (this._bibleLoadPromise) return this._bibleLoadPromise;

        this._bibleLoadPromise = new Promise((resolve, reject) => {
            if (typeof window !== "undefined" && !("profiles" in window)) {
                window.profiles = null;
            }
            const script = document.createElement("script");
            script.src = "bible.js";
            script.async = true;
            script.onload = () => {
                if (Array.isArray(window.profiles) && window.profiles.length > 0) {
                    this._bibleIndex = this.buildBibleIndex(window.profiles);
                    try { window.profiles = null; } catch (e) {}
                    resolve(this._bibleIndex);
                } else {
                    this._bibleLoadPromise = null;
                    reject(new Error("bible.js 未定義 profiles 經文陣列"));
                }
            };
            script.onerror = () => {
                this._bibleLoadPromise = null;
                if (script.parentNode) script.parentNode.removeChild(script);
                reject(new Error("無法載入 bible.js"));
            };
            document.head.appendChild(script);
        });

        return this._bibleLoadPromise;
    }

    // 將經文參照表達式拆解為站內查詢用的章節片段清單（跨章範圍會自動展開中間整章）
    static parseScriptureSegments(book, expr) {
        const segments = [];
        const isSingleChap = this.SINGLE_CHAPTER_BOOKS.has(book);
        const semiParts = String(expr || "").split(/\s*;\s*/).filter(Boolean);

        let currChap = null;
        let lastMode = null;

        // 逐一解析以分號與逗號分隔的各段章節表達式，並展開跨章區間
        semiParts.forEach((semi, sIdx) => {
            if (sIdx > 0 && lastMode === "chapter") {
                currChap = null;
            }

            const commaParts = semi.split(/\s*,\s*/).filter(Boolean);
            commaParts.forEach(rawPart => {
                const cleaned = rawPart.replace(/[()\[\]]/g, "").trim();
                if (!cleaned) return;

                let m;
                if ((m = cleaned.match(/^(\d+):\s*(\d+)[a-zA-Z]?\s*-\s*(\d+):\s*(\d+)[a-zA-Z]?$/))) {
                    const c1 = parseInt(m[1], 10), s1 = parseInt(m[2], 10);
                    const c2 = parseInt(m[3], 10), s2 = parseInt(m[4], 10);
                    if (c1 === c2) {
                        segments.push({ chap: String(c1), start: s1, end: s2 });
                    } else if (c1 < c2) {
                        segments.push({ chap: String(c1), start: s1, end: Infinity });
                        for (let c = c1 + 1; c < c2; c++) segments.push({ chap: String(c), all: true });
                        segments.push({ chap: String(c2), start: 1, end: s2 });
                    }
                    currChap = String(c2);
                    lastMode = "verse";
                    return;
                }

                if (currChap && (m = cleaned.match(/^(\d+)[a-zA-Z]?\s*-\s*(\d+):\s*(\d+)[a-zA-Z]?$/))) {
                    const c1 = parseInt(currChap, 10), s1 = parseInt(m[1], 10);
                    const c2 = parseInt(m[2], 10), s2 = parseInt(m[3], 10);
                    if (c1 === c2) {
                        segments.push({ chap: String(c1), start: s1, end: s2 });
                    } else if (c1 < c2) {
                        segments.push({ chap: String(c1), start: s1, end: Infinity });
                        for (let c = c1 + 1; c < c2; c++) segments.push({ chap: String(c), all: true });
                        segments.push({ chap: String(c2), start: 1, end: s2 });
                    }
                    currChap = String(c2);
                    lastMode = "verse";
                    return;
                }

                if ((m = cleaned.match(/^(\d+):\s*(\d+)[a-zA-Z]?(?:\s*-\s*(\d+)[a-zA-Z]?)?$/))) {
                    const chap = m[1];
                    const s1 = parseInt(m[2], 10);
                    const s2 = m[3] ? parseInt(m[3], 10) : s1;
                    segments.push({ chap, start: s1, end: s2 });
                    currChap = chap;
                    lastMode = "verse";
                    return;
                }

                if ((m = cleaned.match(/^(\d+)[a-zA-Z]?\s*-\s*(\d+)[a-zA-Z]?$/))) {
                    const n1 = parseInt(m[1], 10), n2 = parseInt(m[2], 10);
                    if (isSingleChap && !currChap) {
                        currChap = "1";
                        lastMode = "verse";
                        segments.push({ chap: "1", start: n1, end: n2 });
                    } else if (currChap && lastMode === "verse") {
                        segments.push({ chap: currChap, start: n1, end: n2 });
                    } else {
                        const startChap = Math.min(n1, n2), endChap = Math.max(n1, n2);
                        for (let c = startChap; c <= endChap; c++) segments.push({ chap: String(c), all: true });
                        currChap = String(endChap);
                        lastMode = "chapter";
                    }
                    return;
                }

                if ((m = cleaned.match(/^(\d+)[a-zA-Z]?$/))) {
                    const num = parseInt(m[1], 10);
                    if (currChap && lastMode === "verse") {
                        segments.push({ chap: currChap, start: num, end: num });
                    } else if (isSingleChap) {
                        currChap = "1";
                        if (num === 1) {
                            lastMode = "chapter";
                            segments.push({ chap: "1", all: true });
                        } else {
                            lastMode = "verse";
                            segments.push({ chap: "1", start: num, end: num });
                        }
                    } else {
                        currChap = String(num);
                        lastMode = "chapter";
                        segments.push({ chap: String(num), all: true });
                    }
                }
            });
        });

        return segments;
    }

    // 從包含多段經文或「或」字的字串中，擷取出所有標準書卷與章節參照配對
    static extractScriptureRefs(text) {
        if (!text) return [];
        if (!this._ttsBookRegex) {
            const books = Object.keys(this.FHL_BOOK_MAP).sort((a, b) => b.length - a.length);
            const escaped = books.map(b => b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
            this._ttsBookRegex = new RegExp(`(${escaped})(\\s*)(\\d(?:[\\d:,\\-;\\sa-zA-Z]|\\([\\d:,\\-;\\sa-zA-Z]+\\)|\\[[\\d:,\\-;\\sa-zA-Z]+\\])*)`, "g");
        }
        const refs = [];
        this._ttsBookRegex.lastIndex = 0;
        let m;
        while ((m = this._ttsBookRegex.exec(String(text))) !== null) {
            const book = m[1];
            const expr = m[3].replace(/[,;\s]+$/, "").trim();
            if (expr) refs.push({ book, expr });
        }
        return refs;
    }

    // 依書卷名稱與章節表達式，從站內索引取出不重複且按順序排列的和合本經文陣列
    static async getScriptureContent(book, expr) {
        const segments = this.parseScriptureSegments(book, expr);
        if (!segments || segments.length === 0) return [];

        if (this.APOCRYPHA_BOOK_SET.has(book)) {
            const apoData = await this.ensureApocryphaLoaded();
            const zhRoot = apoData && apoData.zh ? apoData.zh : {};
            const apoBookData = zhRoot[book] || (book === "所羅門智慧書" ? zhRoot["所羅門智訓"] : null);
            if (!apoBookData) return [];

            const verses = [];
            const seenKey = new Set();
            let prevSeq = null;
            let seqCounter = 0;

            segments.forEach(seg => {
                const chapObj = apoBookData[String(seg.chap)];
                if (!chapObj) return;

                const allVerseNums = Object.keys(chapObj)
                    .map(k => parseInt(k, 10))
                    .filter(n => !Number.isNaN(n))
                    .sort((a, b) => a - b);

                if (allVerseNums.length === 0) return;

                const minV = seg.all ? allVerseNums[0] : seg.start;
                const maxV = (seg.all || seg.end === Infinity) ? allVerseNums[allVerseNums.length - 1] : seg.end;
                const picked = allVerseNums.filter(v => v >= minV && v <= maxV);

                picked.forEach(vNum => {
                    const txt = chapObj[String(vNum)];
                    if (typeof txt !== "string" || !txt.trim()) return;
                    const vKey = `${seg.chap}:${vNum}`;
                    if (seenKey.has(vKey)) return;
                    seenKey.add(vKey);

                    const seq = ++seqCounter;
                    const hasGapBefore = prevSeq !== null && seq !== prevSeq + 1;
                    prevSeq = seq;

                    const cleanTxt = txt.replace(/\s+/g, " ").trim();
                    const ref = `${book} ${seg.chap}:${vNum}`;
                    verses.push({
                        chap: String(seg.chap),
                        num: vNum,
                        ref,
                        text: cleanTxt,
                        raw: `${ref} ${cleanTxt}`,
                        hasGapBefore
                    });
                });
            });

            return verses;
        }

        const index = await this.ensureBibleLoaded();
        const abbr = this.FHL_BOOK_MAP[book] || book;
        const bookData = index[abbr];
        if (!bookData) return [];

																 
														  

        const verses = [];
        const seenSeq = new Set();
        let prevSeq = null;

        // 依解析出的各章節區間逐段取出經文，並以 seq 去重及標記是否跳節
        segments.forEach(seg => {
            const chapObj = bookData[String(seg.chap)];
            if (!chapObj) return;

            const allVerseNums = Object.keys(chapObj)
                .map(k => parseInt(k, 10))
                .filter(n => !Number.isNaN(n))
                .sort((a, b) => a - b);

            if (allVerseNums.length === 0) return;

            const minV = seg.all ? allVerseNums[0] : seg.start;
            const maxV = (seg.all || seg.end === Infinity) ? allVerseNums[allVerseNums.length - 1] : seg.end;
            const picked = allVerseNums.filter(v => v >= minV && v <= maxV);

            picked.forEach(vNum => {
                const entry = chapObj[vNum];
                if (!entry || seenSeq.has(entry.seq)) return;
                seenSeq.add(entry.seq);

                const hasGapBefore = prevSeq !== null && entry.seq !== prevSeq + 1;
                prevSeq = entry.seq;

                const spaceIdx = entry.raw.indexOf(" ");
                const ref = spaceIdx !== -1 ? entry.raw.slice(0, spaceIdx) : `${abbr}${seg.chap}:${vNum}`;
                const text = spaceIdx !== -1 ? entry.raw.slice(spaceIdx + 1) : entry.raw;

                verses.push({
                    chap: String(seg.chap),
                    num: vNum,
                    ref,
                    text,
                    raw: entry.raw,
                    hasGapBefore
                });
            });
        });

        return verses;
    }

    // 將文字中的經文出處自動替換為可點擊的超連結（正典連信望愛／站內攔截，次經連思高本並標註）
    static processScriptureLinks(text) {
        if (!text || typeof LectionaryData === "undefined" || !LectionaryData.sigao_book_map) return text;

        if (!this._scriptureRegex) {
            const books = Object.keys(LectionaryData.sigao_book_map).sort((a, b) => b.length - a.length);
            const escaped = books.map(b => b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
            this._scriptureRegex = new RegExp(`(${escaped})(\\s*)(\\d(?:[\\d:,\\-;\\sa-zA-Z]|\\([\\d:,\\-;\\sa-zA-Z]+\\)|\\[[\\d:,\\-;\\sa-zA-Z]+\\])*)`, "g");
        }

        const useMultiVer = this.isMultiVersionEnabled();

        return String(text).replace(this._scriptureRegex, (fullMatch, book, spaceAfterBook, rawRest) => {
            const target = LectionaryData.sigao_book_map[book];
            if (!target) return fullMatch;

            const trailingMatch = rawRest.match(/[,;\s]+$/);
            const trailingSuffix = trailingMatch ? trailingMatch[0] : "";
            const expr = trailingSuffix ? rawRest.slice(0, -trailingSuffix.length) : rawRest;
            if (!expr) return fullMatch;

            const platform = target[0];
            const code = target[1];

            if (platform === "sigao") {
                const chapMatch = expr.match(/^(\d+)/);
                const chap = chapMatch ? chapMatch[1] : "1";
                const internalHref = `#apocrypha-${encodeURIComponent(code || book)}-${chap}`;
                return `<a href="${internalHref}" data-apocrypha-sigao="1" style="color: inherit; text-decoration: none;" onmouseover="this.style.color='#2563eb'" onmouseout="this.style.color='inherit'">${book}${spaceAfterBook}${expr}</a> <span style="font-size: 0.85em; color: #64748b;">(次經)</span>${trailingSuffix}`;
						
													  
																													
								   
            }

            if (platform === "wdb") {
                if (!useMultiVer) {
                    const url = this.buildFhlRwdUrl(book, expr);
                    return this.wrapScriptureAnchor(url, `${book}${spaceAfterBook}${expr}`) + trailingSuffix;
                }
   

                const semiTokens = expr.split(/(\s*;\s*)/);
                const outParts = [];
                let currChap = null;
                let isFirstUnit = true;
 
   

                // 多譯本並列模式：依分號與跨章邊界拆分各段，分別產生對應的並列閱讀網址
                semiTokens.forEach(tok => {
                    if (!tok) return;
                    if (/^\s*;\s*$/.test(tok)) {
                        outParts.push(tok);
                        return;
                    }

                    const commaItems = tok.split(/(\s*,\s*)/);
                    const grouped = [];
                    let bufText = "";
                    let bufHasCross = false;
																				  

                    for (let i = 0; i < commaItems.length; i += 2) {
                        const cItem = commaItems[i];
                        const sepBefore = i > 0 ? commaItems[i - 1] : "";
                        const isCrossItem = /\d+[a-z]?-\s*\d+:\d+/i.test(cItem);
                        const startsNewChap = i > 0 && cItem.includes(":");
																		 
  
   
  
   
 
   
																				  

                        if (i === 0) {
                            bufText = cItem;
                            bufHasCross = isCrossItem;
                        } else if (bufHasCross || isCrossItem || startsNewChap) {
                            grouped.push({ kind: "unit", val: bufText });
                            grouped.push({ kind: "sep", val: sepBefore });
                            bufText = cItem;
                            bufHasCross = isCrossItem;
                        } else {
                            bufText += sepBefore + cItem;
                        }
                    }
                    if (bufText) grouped.push({ kind: "unit", val: bufText });

                    grouped.forEach(g => {
                        if (g.kind === "sep") {
                            outParts.push(g.val);
                            return;
                        }

                        const val = g.val;
                        const trimmed = val.replace(/[()\[\]]/g, "").trim();
                        const label = isFirstUnit ? `${book}${spaceAfterBook}${val}` : val;
                        isFirstUnit = false;
  
																	 
																				  
  
																						  
																		 
  
																	 
   
  
																				  
																							  
																		 
  
   
																		 
 
 

                        let url = "";
                        let m;
                        if ((m = trimmed.match(/^(\d+):(\d+[a-z]?)-\s*(\d+):(\d+[a-z]?)$/i))) {
                            url = this.buildFhlMultiVerUrl(book, m[1], m[2], m[3], m[4]);
                            currChap = m[3];
                        } else if (currChap && (m = trimmed.match(/^(\d+[a-z]?)-\s*(\d+):(\d+[a-z]?)$/i))) {
                            url = this.buildFhlMultiVerUrl(book, currChap, m[1], m[2], m[3]);
                            currChap = m[2];
                        } else if ((m = trimmed.match(/^(\d+):([\d,\-\sa-zA-Z]+)$/))) {
                            url = this.buildFhlMultiVerUrl(book, m[1], m[2]);
                            currChap = m[1];
                        } else if ((m = trimmed.match(/^(\d+)$/))) {
                            url = this.buildFhlMultiVerUrl(book, m[1]);
                            currChap = m[1];
                        } else if ((m = trimmed.match(/^([\d,\-\sa-zA-Z]+)$/))) {
                            if (this.SINGLE_CHAPTER_BOOKS.has(book) && !currChap) currChap = "1";
                            url = this.buildFhlMultiVerUrl(book, currChap || "1", m[1]);
                        } else {
                            const chapM = trimmed.match(/^(\d+)/);
                            const c1 = chapM ? chapM[1] : (currChap || "1");
                            url = this.buildFhlMultiVerUrl(book, c1);
                        }

                        outParts.push(this.wrapScriptureAnchor(url, label));
                    });
                });

                return outParts.join("") + trailingSuffix;
            }

            return fullMatch;
        });
    }

    // 判定指定日期對應的所有教會年節期、主日或特定聖日清單
    static identifyDay(dt) {
        const anchors = this.getAnchors(dt.getFullYear());
        const zh_ords = ["第一", "第二", "第三", "第四", "第五", "第六", "第七", "第八", "第九", "第十"];
        const ords = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth"];
        const arabic_to_zh = {"1": "一", "2": "二", "3": "三", "4": "四", "5": "五", "6": "六", "7": "七", "8": "八", "9": "九", "10": "十", "11": "十一", "12": "十二", "13": "十三", "14": "十四", "15": "十五", "16": "十六", "17": "十七", "18": "十八", "19": "十九", "20": "二十", "21": "二十一", "22": "二十二", "23": "二十三", "24": "二十四", "25": "二十五", "26": "二十六", "27": "二十七", "28": "二十八", "29": "二十九", "30": "三十", "31": "三十一", "32": "三十二", "33": "三十三", "34": "三十四"};
        let events = [];

        const m = dt.getMonth() + 1;
        const d = dt.getDate();

        // 1. 固定節日
        if (m===12 && d===24) events.push(["Christmas", "Christmas Eve", "平安夜"]);
        if (m===12 && d===25) events.push(["Christmas", "Christmas Day", "聖誕節"]);
        if (m===1 && d===1) events.push(["Christmas", "New Year", "新年"]);
        if (this.isSameDay(dt, anchors.epiphany)) events.push(["Epiphany", "Epiphany", "主顯日"]);
        if (m===2 && d===2) events.push(["Epiphany", "Presentation", "主奉獻日"]);
        if (m===3 && d===25) events.push(["Lent", "Annunciation", "天使報喜日"]);
        if (m===5 && d===31) events.push(["Easter", "Visitation", "馬利亞探望伊利沙伯"]);
        if (m===9 && d===14) events.push(["Ordinary Time", "Holy Cross", "聖十字架日"]);
        if (m===10 && d===31) events.push(["Ordinary Time", "Reformation", "宗教改革日"]);
        if (m===11 && d===1) events.push(["Ordinary Time", "All Saints", "諸聖日"]);

        // 感恩節 (計算)
        const getThanksgiving = (yr) => {
            let tmp = new Date(yr, 10, 1);
            while(tmp.getDay() !== 4) tmp = this.addDays(tmp, 1);
            return this.addDays(tmp, 21);
        };
        const getCanadianThanksgiving = (yr) => {
            let tmp = new Date(yr, 9, 1);
            while(tmp.getDay() !== 1) tmp = this.addDays(tmp, 1);
            return this.addDays(tmp, 7);
        };
        if (this.isSameDay(dt, getThanksgiving(dt.getFullYear()))) events.push(["Ordinary Time", "Thanksgiving", "感恩節"]);
        if (this.isSameDay(dt, getCanadianThanksgiving(dt.getFullYear()))) events.push(["Ordinary Time", "Canadian Thanksgiving Day", "加拿大感恩節"]);

        // 2. 復活節相關浮動節日
        if (this.isSameDay(dt, anchors.ash_wednesday)) events.push(["Lent", "Ash Wednesday", "聖灰日"]);
        if (this.isSameDay(dt, anchors.palm_sunday)) events.push(["Holy Week", "Palm Sunday", "棕枝主日"]);
        if (this.isSameDay(dt, this.addDays(anchors.easter, -6))) events.push(["Holy Week", "Monday of Holy Week", "聖週一"]);
        if (this.isSameDay(dt, this.addDays(anchors.easter, -5))) events.push(["Holy Week", "Tuesday of Holy Week", "聖週二"]);
        if (this.isSameDay(dt, this.addDays(anchors.easter, -4))) events.push(["Holy Week", "Wednesday of Holy Week", "聖週三"]);
        if (this.isSameDay(dt, this.addDays(anchors.easter, -3))) events.push(["Holy Week", "Maundy Thursday", "主立聖餐日"]);
        if (this.isSameDay(dt, this.addDays(anchors.easter, -2))) events.push(["Holy Week", "Good Friday", "受難日"]);
        if (this.isSameDay(dt, this.addDays(anchors.easter, -1))) events.push(["Holy Week", "Holy Saturday", "聖週六"]);
        if (this.isSameDay(dt, anchors.ascension)) events.push(["Easter", "Ascension", "基督升天日"]);
        if (this.isSameDay(dt, anchors.easter)) events.push(["Easter", "Easter Evening", "復活節黃昏"]);

        // 3. 週日判定
        if (dt.getDay() === 0) {
            if (this.isSameDay(dt, anchors.easter)) events.push(["Easter", "Easter Sunday", "復活節"]);
            else if (this.isSameDay(dt, anchors.pentecost)) events.push(["Pentecost", "Pentecost Sunday", "聖靈降臨主日"]);
            else if (this.isSameDay(dt, anchors.trinity)) events.push(["Ordinary Time", "Trinity Sunday", "三一主日"]);
            else if (this.isSameDay(dt, anchors.christ_the_king)) events.push(["Ordinary Time", "Christ the King", "基督君王主日"]);

            else if (dt >= anchors.advent1 && dt <= this.addDays(anchors.advent1, 21)) {
                const idx = Math.floor(this.diffDays(anchors.advent1, dt) / 7);
                events.push(["Advent", `${ords[idx]} Sunday`, `將臨期${zh_ords[idx]}主日`]);
            } 
            else {
                const prev_xmas = m === 1 ? new Date(dt.getFullYear() - 1, 11, 25) : new Date(dt.getFullYear(), 11, 25);
                if ((dt > prev_xmas && dt < anchors.epiphany) || (dt > new Date(dt.getFullYear(), 11, 25) && dt <= new Date(dt.getFullYear(), 11, 31))) {
                    const idx = Math.floor(this.diffDays(prev_xmas, dt) / 7);
                    events.push(["Christmas", `${ords[idx]} Sunday`, `聖誕期${zh_ords[idx]}主日`]);
                }
                else if (dt > anchors.epiphany && dt < anchors.ash_wednesday) {
                    if (this.addDays(dt, 7) >= anchors.ash_wednesday) {
                        events.push(["Epiphany", "Transfiguration", "登山變像主日"]);
                    } else {
                        const epDay = anchors.epiphany.getDay();
                        const base_sun = this.addDays(anchors.epiphany, epDay !== 0 ? (7 - epDay) : 7);
                        const idx = Math.floor(this.diffDays(base_sun, dt) / 7);
                        if (idx === 0) events.push(["Epiphany", "First Sunday", "耶穌受洗主日"]);
                        else events.push(["Epiphany", `${ords[idx]} Sunday`, `顯現後${zh_ords[idx]}主日`]);
                    }
                }
                else if (dt > anchors.ash_wednesday && dt < anchors.palm_sunday) {
                    const base_sun = this.addDays(anchors.ash_wednesday, 7 - anchors.ash_wednesday.getDay());
                    const idx = Math.floor(this.diffDays(base_sun, dt) / 7);
                    events.push(["Lent", `${ords[idx]} Sunday`, `預苦期${zh_ords[idx]}主日`]);
                }
                else if (dt > anchors.easter && dt < anchors.pentecost) {
                    const idx = Math.floor(this.diffDays(anchors.easter, dt) / 7);
                    events.push(["Easter", `${ords[idx]} Sunday`, `復活期${zh_ords[idx]}主日`]);
                }
                // 三一主日後至基督君王主日前的常年期主日：由將臨期倒推計算第幾組經課（Proper）
                else if (dt > anchors.trinity && dt < anchors.christ_the_king) {
                    const weeks_before_advent = Math.floor(this.diffDays(dt, anchors.advent1) / 7);
                    const proper_num = 30 - weeks_before_advent;
                    if (proper_num > 0) {
                        const zhNum = arabic_to_zh[proper_num.toString()] || proper_num.toString();

                        const weeks_after_pentecost = Math.floor(this.diffDays(anchors.pentecost, dt) / 7);
                        const zhPentNum = arabic_to_zh[weeks_after_pentecost.toString()] || weeks_after_pentecost.toString();

                        events.push(["Ordinary Time", `Proper ${proper_num}`, `常年期第${zhNum}組經課 (聖靈降臨後第${zhPentNum}主日)`]);
                    }
                }
            }
        }

        // 去除同日重複判定的事件項目
        const unique = [];
        const seen = new Set();
        events.forEach(e => {
            const key = e.join("|");
            if (!seen.has(key)) {
                seen.add(key);
                unique.push(e);
            }
        });
        // 若當天落在聖週（棕枝主日至聖週六），聖週原則優先，完全取代同日撞期的其他節日（如 3/25 天使報喜日）
        const resolved = unique.some(e => e[0] === "Holy Week")
            ? unique.filter(e => e[0] === "Holy Week")
            : unique;

        resolved.sort((a, b) => (a[1].includes("Evening") ? 1 : 0) - (b[1].includes("Evening") ? 1 : 0));
        return resolved.length > 0 ? resolved : null;
    }

    // 取得指定日期的完整三代經課資料（含經文雙軌結構、備援詩歌、禮儀顏色與節期意義）
    static getLectionary(dateObj) {
        const eventsInfo = this.identifyDay(dateObj);
        if (!eventsInfo) return null;

        const cycle = this.getCycle(dateObj);
        const cycleZhMap = {"A": "甲年", "B": "乙年", "C": "丙年"};

        let results = [];
        // 逐一組裝當日每個節期／聖日事件的經文與屬性物件
        eventsInfo.forEach(evt => {
            const season = evt[0], sunday = evt[1], rawName = evt[2];
            const lookupSunday = sunday === "Canadian Thanksgiving Day" ? "Thanksgiving" : sunday;

            const cycleScriptures = LectionaryData.scripture_patch[cycle] || {};
            const scriptures = cycleScriptures[`${season}|${lookupSunday}`] || [];

            const isSpecial = ["Thanksgiving", "Holy Cross", "Reformation", "All Saints"].includes(lookupSunday);
            if (scriptures.length === 0 && !isSpecial) return;

            let structScriptures = { general: [], track_semi_continuous: [], track_complementary: [] };
            let currTrack = "general";

            // 依【半連續式】與【呼應式】標記將經文分流，並為含章節數字的經文加上連結
            scriptures.forEach(s => {
                if (!s) return;
                if (s.includes("【半連續式】")) { currTrack = "track_semi_continuous"; return; }
                if (s.includes("【呼應式】")) { currTrack = "track_complementary"; return; }
                let clean = s.replace(/<div[^>]*>/g, '').replace('</div>', '');
                if (/\d/.test(clean) && !clean.startsWith("【")) {
                    clean = this.processScriptureLinks(clean);
                }
                structScriptures[currTrack].push(clean);
            });

            if (lookupSunday === "Thanksgiving") {
                structScriptures.general.push("🦃太18:18 我實在告訴你們，凡你們在地上所捆綁的，在天上也要捆綁；凡你們在地上所釋放的，在天上也要釋放。🦃");
            }

            const wrapYtLink = (h) => {
                const searchKw = encodeURIComponent(h.replace(/：/g, " "));
                const ytUrl = `https://www.youtube.com/results?search_query=${searchKw}`;
                return `<a href="${ytUrl}" target="_blank" style="color: inherit; text-decoration: none;" onmouseover="this.style.color='#2563eb'" onmouseout="this.style.color='inherit'">${h}</a>`;
            };

            let cHymns = [];
            const yearDict = LectionaryData.classical_hymns_map[`${season}|${lookupSunday}`];
            if (yearDict) {
                let rawC = (yearDict[cycle] || []).concat(yearDict["All"] || []);
                rawC = [...new Set(rawC)];
                cHymns = rawC.map(h => wrapYtLink(h));
            }

            let rawM = LectionaryData.hymn_map[`${season}|${lookupSunday}`];
            if (!rawM) rawM = LectionaryData.hymn_map[`${season}|None`] || [];
            let mHymns = rawM.map(h => wrapYtLink(h));

            results.push({
                date: dateObj.toISOString().split('T')[0],
                title: rawName,
                cycleName: cycleZhMap[cycle] || "",
                scriptures: structScriptures,
                classical_hymns: cHymns,
                modern_hymns: mHymns,
                color: this.getLiturgicalColor(season, lookupSunday),
                meaning: LectionaryData.season_meaning_map[season] || "",
                season: season,
                is_evening: sunday.includes("Evening")
            });
        });

        return results.length > 0 ? results : null;
    }
}
