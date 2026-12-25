// What a visitor might say back to a verse: an answer, if it ends by asking something; then what takes up a word of it, the rarer words
// first; and then something that can be said to anything.
export type Reply = readonly [chinese: string, english: string];

const ANSWERS: readonly (readonly [RegExp, ...Reply])[] = [
  [/記得[^。？！]*？$/, "我記得。", "I remember."], [/忘[^。？！]*？$/, "我沒有忘。", "I haven’t forgotten."], [/愛[^。？！]*？$/, "我愛你。", "I love you."], [/聽[^。？！]*？$/, "我聽見了。", "I hear it."],
  [/誰[^。？！]*？$/, "是我。", "It’s me."], [/(?:在|來)[^。？！]*？$/, "我在。", "I’m here."], [/嗎？$/, "是。", "Yes."], [/？$/, "你說呢？", "What do you think?"],
];
const TAKES: readonly (readonly [RegExp, ...Reply])[] = [
  [/貓/, "是誰的貓？", "Whose cat is it?"], [/[螢燈]/, "燈還亮著嗎？", "Is the light still on?"], [/舟/, "舟要去哪裡？", "Where is the boat going?"], [/[雪霜寒冷冬]/, "你那裡冷嗎？", "Is it cold there?"], [/雨/, "你那裡在下雨嗎？", "Is it raining there?"],
  [/星/, "你看見多少星？", "How many stars can you see?"], [/娘/, "說說你娘吧。", "Tell me about your mother."], [/家/, "家在哪裡？", "Where is home?"], [/夢/, "是什麼夢？", "What was the dream?"], [/月/, "是同一個月亮嗎？", "Is it the same moon?"],
  [/[江水潮]/, "水要去哪裡？", "Where does the water go?"], [/風/, "風要去哪裡？", "Where is the wind going?"], [/春/, "你那裡是春天嗎？", "Is it spring there?"], [/[花朵梨桃荷蝶]/, "是什麼花？", "What flower is it?"], [/[葉樹枝]/, "是什麼樹？", "What tree is it?"],
  [/[唱歌曲]/, "唱給我聽吧。", "Sing it for me."], [/[詩寫信頁]/, "再為我寫一句吧。", "Write me another line."], [/[想念思][你君汝]/, "我也想你。", "I miss you too."], [/等/, "你在等誰？", "Who are you waiting for?"], [/忘/, "我不會忘的。", "I won’t forget."],
  [/記得/, "你記得什麼？", "What do you remember?"], [/名/, "叫我的名字。", "Say my name."], [/[聽聲音]/, "你聽見什麼？", "What do you hear?"], [/[夜晚夕宵]/, "你那裡是夜裡嗎？", "Is it night there?"], [/心/, "你心裡有什麼？", "What is in your heart?"], [/愛/, "我也愛你。", "I love you too."],
  [/[回歸返]/, "你什麼時候回來？", "When will you come back?"], [/來/, "你什麼時候來？", "When will you come?"], [/[年歲]/, "有多少年了？", "How many years has it been?"], [/誰/, "你說的是誰？", "Who do you mean?"], [/知道/, "你知道什麼？", "What do you know?"],
  [/[天遠]/, "有多遠？", "How far is it?"], [/[說話]/, "再說一遍吧。", "Say it again."], [/人/, "是誰？", "Who is it?"], [/在/, "你在哪裡？", "Where are you?"],
];
const ANYWAY: readonly Reply[] = [
  ["那是什麼意思？", "What do you mean?"], ["我喜歡。", "I like that."], ["你在想什麼？", "What are you thinking about?"], ["真的嗎？", "Really?"], ["還有呢？", "What else?"], ["你好嗎？", "How are you?"], ["說給我聽吧。", "Tell me about it."], ["我也是。", "Me too."],
  ["你想去哪裡？", "Where would you like to go?"], ["為什麼？", "Why?"], ["你怕什麼？", "What are you afraid of?"], ["我聽著。", "I’m listening."], ["你今天做了什麼？", "What did you do today?"], ["多說一點。", "Tell me more."], ["你喜歡什麼？", "What do you like?"], ["你會想我嗎？", "Will you miss me?"],
];

const takes = (verse: string) => TAKES.filter(([when]) => when.test(verse)).map(([, ...reply]): Reply => reply);
/** Up to three, for the last of these verses. Nothing that has been said already, nor what was offered for the verse before. */
export function replies(turns: readonly { you: string; its: string }[]): Reply[] {
  const verse = turns.at(-1)?.its.replace(/\s+/g, "") ?? "";
  if (!verse) return [];
  const had = new Set([...turns.map(({ you }) => you), ...takes(turns.at(-2)?.its ?? "").slice(0, 2).map(([chinese]) => chinese)]), free = ([chinese]: Reply) => !had.has(chinese);
  const [, ...answer] = ANSWERS.find(([when]) => when.test(verse)) ?? [], out = answer.length ? [answer as unknown as Reply].filter(free) : [];
  // (Not two about the same.)
  const about = [...(out[0]?.[0] ?? "")].filter((letter) => !"我你是在說呢沒有了。？".includes(letter));
  out.push(...takes(verse).filter((one) => free(one) && !about.some((letter) => one[0].includes(letter))).slice(0, 2 - out.length));
  // (These go round, for they would soon be known by heart.)
  for (let k = (turns.length - 1) * 3; out.length < 3; k += 1) { const one = ANYWAY[k % ANYWAY.length]; if (free(one) || k > turns.length * 3 + ANYWAY.length) out.push(one); }
  return out;
}
/** All of them, for the characters they are written in to be checked. */
export const every = [...ANSWERS, ...TAKES].map(([, chinese]) => chinese).concat(ANYWAY.map(([chinese]) => chinese));
