import { uniqueWords, type Dictionary, type Word } from './words';

export interface DrillCourse {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  focusKeys: string[];
  wordLimit: number;
  dict: Dictionary;
}

const makeWords = (dictId: string, lines: string): Word[] =>
  uniqueWords(
    lines
      .trim()
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean)
      .map(line => {
        const [display, reading] = line.split(/\s+/);
        return { display, reading: reading ?? display };
      }),
    dictId,
  );

export const DRILL_CATALOG: DrillCourse[] = [
  {
    id: 'drill-home',
    name: 'ホームポジション基礎',
    subtitle: 'HOME ROW & CORE VOWELS',
    description: 'ASDF JKL; の定位置を崩さず、母音と基本子音を滑らかに繋ぐ基礎練習。',
    focusKeys: ['a', 's', 'd', 'f', 'j', 'k', 'l'],
    wordLimit: 20,
    dict: {
      id: 'drill-home',
      name: 'ホームポジション基礎',
      label: 'DRILL / HOME',
      words: makeWords('drill-home', `
        朝 あさ
        傘 かさ
        坂 さか
        鷹 たか
        花 はな
        中 なか
        肩 かた
        出す だす
        橋 はし
        菓子 かし
        明日 あした
        探す さがす
        確か たしか
        彼方 かなた
        話す はなす
        魚 さかな
        宝 たから
        穏やか おだやか
        静か しずか
        浅瀬 あさせ
        形 かたち
        風 かぜ
        砂浜 すなはま
        朝日 あさひ
        灯台 とうだい
        仲間 なかま
        早足 はやあし
        田舎 いなか
      `),
    },
  },
  {
    id: 'drill-yoon',
    name: '拗音・促音・撥音',
    subtitle: 'CONTRACTED, GEMINATE & NASAL',
    description: '「しゃ・ちゅ・きょ」「っ（子音重ね）」「ん（nn / 単独n）」のリズムを体で覚える。',
    focusKeys: ['y', 'h', 'n', 't', '-'],
    wordLimit: 20,
    dict: {
      id: 'drill-yoon',
      name: '拗音・促音・撥音',
      label: 'DRILL / RHYTHM',
      words: makeWords('drill-yoon', `
        写真 しゃしん
        注意 ちゅうい
        去年 きょねん
        住所 じゅうしょ
        切手 きって
        雑誌 ざっし
        一緒 いっしょ
        喫茶店 きっさてん
        新幹線 しんかんせん
        準備 じゅんび
        病院 びょういん
        旅行 りょこう
        発見 はっけん
        決心 けっしん
        電光石火 でんこうせっか
        百発百中 ひゃっぱつひゃくちゅう
        瞬発力 しゅんぱつりょく
        青春 せいしゅん
        図書館 としょかん
        感謝 かんしゃ
        挑戦 ちょうせん
        真剣 しんけん
        突風 とっぷう
        真っ白 まっしろ
        集中力 しゅうちゅうりょく
        出発 しゅっぱつ
      `),
    },
  },
  {
    id: 'drill-left',
    name: '左手強化ドリル',
    subtitle: 'LEFT HAND AGILITY',
    description: '左手で担当する Q W E R T A S D F G Z X C V B の打鍵速度と正確性を集中強化。',
    focusKeys: ['q', 'w', 'e', 'r', 't', 'a', 's', 'd', 'f', 'g', 'z', 'x', 'c', 'v', 'b'],
    wordLimit: 20,
    dict: {
      id: 'drill-left',
      name: '左手強化ドリル',
      label: 'DRILL / LEFT HAND',
      words: makeWords('drill-left', `
        世界 せかい
        手紙 てがみ
        風 かぜ
        電話 でんわ
        学校 がっこう
        映画 えいが
        建物 たてもの
        忘れる わすれる
        勉強 べんきょう
        元気 げんき
        素晴らしい すばらしい
        翼 つばさ
        桜 さくら
        星座 せいざ
        天気 てんき
        速度 そくど
        全力 ぜんりょく
        技術 ぎじゅつ
        階段 かいだん
        砂漠 さばく
        鉄橋 てっきょう
        絶景 ぜっけい
        達成 たっせい
        伝説 でんせつ
        冒険 ぼうけん
        宝石 ほうせき
      `),
    },
  },
  {
    id: 'drill-right',
    name: '右手強化ドリル',
    subtitle: 'RIGHT HAND PRECISION',
    description: '右手で担当する Y U I O P H J K L N M の移動とリズムを滑らかに整える。',
    focusKeys: ['y', 'u', 'i', 'o', 'p', 'h', 'j', 'k', 'l', 'n', 'm'],
    wordLimit: 20,
    dict: {
      id: 'drill-right',
      name: '右手強化ドリル',
      label: 'DRILL / RIGHT HAND',
      words: makeWords('drill-right', `
        日本 にほん
        気持ち きもち
        昨日 きのう
        未来 みらい
        光 ひかり
        夢 ゆめ
        本物 ほんもの
        音楽 おんがく
        公園 こうえん
        満月 まんげつ
        星空 ほしぞら
        もうすぐ もうすぐ
        人気 にんき
        勇気 ゆうき
        響き ひびき
        森 もり
        海 うみ
        雪 ゆき
        虹 にじ
        太陽 たいよう
        記念 きねん
        物語 ものがたり
        目標 もくひょう
        記憶 きおく
        輝き かがやき
        希望 きぼう
      `),
    },
  },
  {
    id: 'drill-pinky',
    name: '小指・薬指強化',
    subtitle: 'PINKY & RING FINGER CONTROL',
    description: '崩れやすい P・A・Q・Z・O・L と長音「ー」を精密にコントロールする上級基礎。',
    focusKeys: ['p', 'a', 'q', 'z', 'o', 'l', '-', ',', '.'],
    wordLimit: 20,
    dict: {
      id: 'drill-pinky',
      name: '小指・薬指強化',
      label: 'DRILL / PINKY',
      words: makeWords('drill-pinky', `
        パソコン ぱそこん
        プログラム ぷろぐらむ
        パーティー ぱーてぃー
        スポーツ すぽーつ
        キーボード きーぼーど
        ローマ字 ろーまじ
        青い あおい
        大きい おおきい
        ポケット ぽけっと
        ページ ぺーじ
        カード かーど
        プリン ぷりん
        ピアノ ぴあの
        パンケーキ ぱんけーき
        ポスター ぽすたー
        おはよう おはよう
        パスポート ぱすぽーと
        ポイント ぽいんと
        プロペラ ぷろぺら
        オパール おぱーる
        ゾウ ぞう
        ランプ らんぷ
        ロープ ろーぷ
        テープ てーぷ
        スープ すーぷ
        アップル あっぷる
      `),
    },
  },
];

export function getDrillCourse(id: string): DrillCourse | undefined {
  return DRILL_CATALOG.find(d => d.id === id);
}

/** Build a clean, deduplicated review dictionary from words missed in a run. */
export function buildReviewDictionary(words: Word[], label = '苦手ワード復習'): Dictionary {
  const unique = uniqueWords(words.map(w => ({ display: w.display, reading: w.reading, source: w.source })), 'review-missed');
  return {
    id: 'review-missed',
    name: label,
    label: 'REVIEW / MISSED',
    words: unique,
  };
}
