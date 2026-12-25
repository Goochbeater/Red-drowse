// The 384 characters and marks that Daughter reads and writes, in the order it numbers them.
const VOCABULARY = "~＊。我你愛\n來，的也年一了唱月還 ？花兒聽是夢嗎得在知妳春聲呀如不時歌見歲記忘有問誰名說裏字生君明今青又給日候白人都風千去早初相想昨麼天她道衣輕開晚這要那心多好等影何過歸呢音答會！每點回們夜上亦枝到雨真可落長啊再喚就盈著願玉未暖之冬梨為沒起與樣樂前中聞姊間久遠已秋曾葉頭同幾妹吧十個此髮買像喜老女識故絲及水裡雪光娘思寫更留下家很以歡疼只後紅流看新朵似念成兩手盡萬無若少猶小而吹離兮望世雲寸汝啦句親走能尋身空最吾星第從叫燈總處別隨耳戲金哪百三餘亮戀當深信霜學美意穿遲待讓螢夕舟自里朝酒冷山所共二醉次飛原做然太邊微於返貓清怎越色四滿照謝片完寒憶賣甚出許夏入欲塵杯者曲子依笑情詩荷弦桃才經將舊香侯教七淚戴響宵言窗頁蝶華至漢潮寂永藍寄鈴夠期醒珠樹什童告價路煙草他直碎慢方睡重嘛換訴地復怕行分帶和懷刻黃喊姐皆木橋搬盞門把住袖火面終魂昔繡江輪遍逢半覺雙呼滴話敢眼幸季先午琴紙吻債";
export const LETTERS = [...VOCABULARY];
const numbers = new Map(LETTERS.map((letter, id) => [letter, id]));

/** What starts a verse, what stands for a character it doesn't know, and the end of a line. */
export const START = 0, UNKNOWN = 1, BREAK = numbers.get("\n")!, STOP = numbers.get("。")!;
export const known = (letter: string) => numbers.has(letter);
export const numberOf = (letter: string) => numbers.get(letter) ?? UNKNOWN;
export const numbered = (text: string) => Array.from(text, numberOf);
export const spelled = (ids: Iterable<number>) => Array.from(ids, (id) => LETTERS[id]).join("");
/** Whether a character ends a sentence. */
export const ends = (id: number) => id === STOP || id === BREAK || LETTERS[id] === "？" || LETTERS[id] === "！";
/** Whether it is a mark rather than a character. */
export const isMark = (id: number) => "~＊。，？！ \n".includes(LETTERS[id]);
