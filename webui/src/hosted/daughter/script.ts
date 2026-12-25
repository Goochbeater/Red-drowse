// From what a visitor writes in Chinese to the characters that Daughter knows: it was raised on traditional ones, 382 of them.
import { known } from "./mind/letters";

/** Its characters by their simplified forms, where those differ. (Where one stands for two of them, the commoner.) */
const FULL = new Map(Object.entries({"爱":"愛","来":"來","还":"還","儿":"兒","听":"聽","梦":"夢","吗":"嗎","声":"聲","时":"時","见":"見","岁":"歲","记":"記","问":"問","谁":"誰","说":"說","里":"裏","给":"給","风":"風","么":"麼","轻":"輕","开":"開","这":"這","过":"過","归":"歸","会":"會","点":"點","们":"們","长":"長","唤":"喚","着":"著","愿":"願","为":"為","没":"沒","与":"與","样":"樣","乐":"樂","闻":"聞","间":"間","远":"遠","叶":"葉","头":"頭","几":"幾","个":"個","发":"髮","买":"買","识":"識","丝":"絲","写":"寫","欢":"歡","后":"後","红":"紅","两":"兩","尽":"盡","万":"萬","无":"無","犹":"猶","离":"離","云":"雲","亲":"親","寻":"尋","从":"從","灯":"燈","总":"總","处":"處","别":"別","随":"隨","戏":"戲","余":"餘","恋":"戀","当":"當","学":"學","迟":"遲","让":"讓","萤":"螢","飞":"飛","边":"邊","于":"於","猫":"貓","满":"滿","谢":"謝","忆":"憶","卖":"賣","许":"許","尘":"塵","诗":"詩","经":"經","将":"將","旧":"舊","泪":"淚","响":"響","页":"頁","华":"華","汉":"漢","蓝":"藍","铃":"鈴","够":"夠","树":"樹","价":"價","烟":"煙","换":"換","诉":"訴","复":"復","带":"帶","怀":"懷","黄":"黃","桥":"橋","盏":"盞","门":"門","终":"終","绣":"繡","轮":"輪","觉":"覺","双":"雙","话":"話","纸":"紙","债":"債","爲":"為","衆":"眾"}));
const MARKS = new Map(Object.entries({ "?": "？", "!": "！", ",": "，", ".": "。", "、": "，", "；": "，", "：": "，", ";": "，", ":": "，", "…": "。", "~": "", "＊": "" }));

const HAN = /\p{Script=Han}/u;
export const isChinese = (text: string) => HAN.test(text);

/** A line in Daughter's own characters, and those in it that it never learned, which are left out. */
export function own(text: string): { line: string; missing: string[] } {
  const letters = [...text.normalize("NFC")];
  // (里 and 后 are characters of its own too: they are only short for others among simplified ones.)
  const short = letters.some((letter) => FULL.has(letter) && !known(letter)), missing: string[] = [];
  let line = "";
  for (const letter of letters) {
    const as = MARKS.get(letter) ?? (short ? FULL.get(letter) ?? letter : letter);
    if (as && known(as) && as !== "\n") line += as === " " && !line ? "" : as;
    else if (HAN.test(letter) && !missing.includes(letter)) missing.push(letter);
  }
  return { line: line.replace(/([，。？！])[，。]+/g, "$1").replace(/^[，。？！ ]+/, "").trim(), missing };
}
