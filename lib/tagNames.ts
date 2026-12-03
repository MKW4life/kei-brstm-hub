export type TagDefinition = { name: string; name_en: string };
export type TagSuggestion = { name: string; name_ja: string; name_en: string; aliases: string[] };

// Keys are the stored tags. The first two values are the Japanese and English
// labels. Extra spellings support abbreviations and historical search terms.
const names: Record<string, readonly [string, string, ...string[]]> = {
  "3DS": ["ニンテンドー3DS", "Nintendo 3DS"],
  "a_hisa": ["a_hisa", "a_hisa"],
  "angry bird": ["アングリーバード", "Angry Birds"],
  "Arcaea": ["Arcaea", "Arcaea", "アーケア"],
  "Asphalt 8": ["アスファルト8：Airborne", "Asphalt 8: Airborne", "アスファルト8"],
  "Atelier Totori": ["トトリのアトリエ ～アーランドの錬金術士2～", "Atelier Totori: The Adventurer of Arland", "トトリのアトリエ"],
  "BOFU": ["BMS OF FIGHTERS ULTIMATE", "BMS OF FIGHTERS ULTIMATE", "THE BMS OF FIGHTERS ULTIMATE", "大血戦"],
  "BW": ["ポケットモンスター ブラック・ホワイト", "Pokémon Black and White", "Pokemon Black and White", "ポケモンBW", "Black & White"],
  "CHUNITHM": ["チュウニズム", "CHUNITHM"],
  "Classical": ["クラシック音楽", "Classical Music", "クラシック"],
  "crossbeats": ["クロスビーツ", "crossbeats REV.", "CROSS×BEATS"],
  "Cytus": ["Cytus", "Cytus", "サイタス"],
  "Dance Dance Revolution": ["ダンスダンスレボリューション", "DanceDanceRevolution", "DDR"],
  "DANCERUSH STARDOM": ["DANCERUSH STARDOM", "DANCERUSH STARDOM", "ダンスラッシュ"],
  "Deemo": ["DEEMO", "DEEMO", "ディーモ"],
  "DJ YOSHITAKA": ["DJ YOSHITAKA", "DJ YOSHITAKA"],
  "DPPT": ["ポケットモンスター ダイヤモンド・パール・プラチナ", "Pokémon Diamond / Pearl / Platinum", "ダイパ", "ダイパプラチナ", "Pokemon DPPt"],
  "ETIA.": ["ETIA.", "ETIA."],
  "Eurobeat": ["ユーロビート", "Eurobeat"],
  "Fortune Trinity": ["フォーチュントリニティ", "FORTUNE TRINITY"],
  "Free Music": ["フリー音楽", "Free Music", "フリーBGM"],
  "Friday Night Funkin'": ["フライデーナイトファンキン", "Friday Night Funkin’", "FNF", "Friday Night Funkin"],
  "Game Boy": ["ゲームボーイ", "Game Boy"],
  "God Eater": ["ゴッドイーター", "GOD EATER"],
  "GROOVE COASTER": ["グルーヴコースター", "GROOVE COASTER", "グルコス"],
  "HGSS": ["ポケットモンスター ハートゴールド・ソウルシルバー", "Pokémon HeartGold and SoulSilver", "ポケモンHGSS", "Pokemon HeartGold and SoulSilver"],
  "IIDX": ["beatmania IIDX", "beatmania IIDX", "ビートマニアIIDX", "弐寺"],
  "jubeat": ["jubeat", "jubeat", "ユビート"],
  "maimai": ["maimai", "maimai", "マイマイ"],
  "Mario": ["マリオ", "Mario", "Super Mario", "スーパーマリオ"],
  "Mario Galaxy": ["スーパーマリオギャラクシー", "Super Mario Galaxy", "マリオギャラクシー"],
  "Mario Party": ["マリオパーティ", "Mario Party"],
  "Medal Game": ["メダルゲーム", "Medal Game"],
  "Muse Dash": ["Muse Dash", "Muse Dash", "ミューズダッシュ"],
  "Music Pack": ["ミュージックパック", "Music Pack"],
  "My Little Pony": ["マイリトルポニー", "My Little Pony", "MLP"],
  "NieR:Automata": ["ニーア オートマタ", "NieR:Automata", "NieR Automata", "ニーアオートマタ"],
  "Nightcore": ["ナイトコア", "Nightcore"],
  "No tag": ["タグなし", "No tag"],
  "ORAS": ["ポケットモンスター オメガルビー・アルファサファイア", "Pokémon Omega Ruby and Alpha Sapphire", "ポケモンORAS", "Pokemon Omega Ruby and Alpha Sapphire"],
  "osu!": ["osu!", "osu!"],
  "P*Light": ["P*Light", "P*Light"],
  "Pachislot": ["パチスロ", "Pachislot"],
  "PERSONA": ["ペルソナ", "Persona"],
  "Phigros": ["Phigros", "Phigros", "フィグロス"],
  "Pokemon": ["ポケモン", "Pokémon", "ポケットモンスター"],
  "PokéPark 2": ["ポケパーク2 ～Beyond the World～", "PokéPark 2: Wonders Beyond", "PokePark 2", "ポケパーク2", "ビヨンド・ザ・ワールド"],
  "pop'n music": ["ポップンミュージック", "pop’n music", "ポップン"],
  "Power Pros": ["実況パワフルプロ野球", "Power Pros", "パワプロ", "Jikkyō Powerful Pro Yakyū"],
  "PSYQUI": ["PSYQUI", "PSYQUI"],
  "Re:ゼロから始める異世界生活 (Re:Zero)": ["Re:ゼロから始める異世界生活", "Re:ZERO -Starting Life in Another World-", "Re:Zero", "リゼロ"],
  "Red/Green": ["ポケットモンスター 赤・緑", "Pokémon Red and Green", "Pokémon Red/Green", "ポケモン赤緑"],
  "REFLEC BEAT": ["リフレクビート", "REFLEC BEAT"],
  "Rock music": ["ロック音楽", "Rock Music", "ロック"],
  "Rotaeno": ["Rotaeno", "Rotaeno", "ロテーノ"],
  "Sdorica": ["スドリカ", "Sdorica"],
  "SDVX": ["SOUND VOLTEX", "SOUND VOLTEX", "サウンドボルテックス", "ボルテ"],
  "Splatoon": ["スプラトゥーン", "Splatoon"],
  "The Amazing Race": ["アメージング・レース", "The Amazing Race", "アメージングレース"],
  "Undertale": ["アンダーテイル", "UNDERTALE"],
  "WACCA": ["WACCA", "WACCA", "ワッカ"],
  "XY": ["ポケットモンスター X・Y", "Pokémon X and Y", "ポケモンXY", "Pokemon X and Y"],
  "アークナイツ": ["アークナイツ", "Arknights"],
  "アニメ": ["アニメ", "Anime"],
  "エヴァンゲリオン (Evangelion)": ["エヴァンゲリオン", "Evangelion", "エヴァ", "Neon Genesis Evangelion"],
  "オンゲキ": ["オンゲキ", "ONGEKI"],
  "カウボーイビバップ": ["カウボーイビバップ", "Cowboy Bebop"],
  "ジョジョの奇妙な冒険 (JoJo's Bizarre Adventure)": ["ジョジョの奇妙な冒険", "JoJo’s Bizarre Adventure", "JoJo's Bizarre Adventure", "ジョジョ"],
  "シンクロニカ (Synchronica)": ["シンクロニカ", "Synchronica"],
  "スーパーマリオRPG": ["スーパーマリオRPG", "Super Mario RPG"],
  "ゼルダの伝説 (The Legend of Zelda)": ["ゼルダの伝説", "The Legend of Zelda", "ゼルダ"],
  "ソウルキャリバー (SOUL CALIBUR)": ["ソウルキャリバー", "SOULCALIBUR", "SOUL CALIBUR"],
  "ソニック (Sonic)": ["ソニック", "Sonic", "Sonic the Hedgehog"],
  "どうぶつの森 (Animal Crossing)": ["どうぶつの森", "Animal Crossing", "どう森"],
  "トラスティベル 〜ショパンの夢〜 (Eternal Sonata)": ["トラスティベル ～ショパンの夢～", "Eternal Sonata", "トラスティベル"],
  "パズドラ (Puzzle&Dragons)": ["パズル＆ドラゴンズ", "Puzzle & Dragons", "パズドラ", "Puzzle&Dragons"],
  "パルテナの鏡 (Kid Icarus)": ["パルテナの鏡", "Kid Icarus"],
  "ブルーアーカイブ -Blue Archive-": ["ブルーアーカイブ", "Blue Archive", "ブルアカ"],
  "ボーカロイド(Vocaloid)": ["ボーカロイド", "VOCALOID", "ボカロ"],
  "ポケモン不思議のダンジョン": ["ポケモン不思議のダンジョン", "Pokémon Mystery Dungeon", "Pokemon Mystery Dungeon", "ポケダン", "PMD"],
  "マリオ＆ソニック オリンピック": ["マリオ＆ソニック オリンピック", "Mario & Sonic at the Olympic Games", "マリオ＆ソニック"],
  "モンスト (Monster Strike)": ["モンスターストライク", "Monster Strike", "モンスト"],
  "モンハン (Monster Hunter)": ["モンスターハンター", "Monster Hunter", "モンハン"],
  "ラブリー乙姫": ["ラブリー乙姫", "Lovely Otohime"],
  "リズム怪盗R (Rhythm Thief )": ["リズム怪盗R 皇帝ナポレオンの遺産", "Rhythm Thief & the Emperor’s Treasure", "Rhythm Thief", "リズム怪盗R"],
  "ワールドダイスター 夢のステラリウム (ユメステ)": ["ワールドダイスター 夢のステラリウム", "World Dai Star: Dream Stellarium", "ユメステ", "Yumeste"],
  "ワールドトリガー (World Trigger)": ["ワールドトリガー", "World Trigger", "ワートリ"],
  "暗殺教室 (Assassination Classroom)": ["暗殺教室", "Assassination Classroom"],
  "仮面ライダー (Kamen Rider)": ["仮面ライダー", "Kamen Rider"],
  "革命機ヴァルヴレイヴ": ["革命機ヴァルヴレイヴ", "Valvrave the Liberator", "ヴァルヴレイヴ"],
  "削除/Sakuzyo": ["削除", "Sakuzyo"],
  "星のカービィ (Kirby)": ["星のカービィ", "Kirby"],
  "太鼓の達人 (Taiko no Tatsujin)": ["太鼓の達人", "Taiko no Tatsujin"],
  "大乱闘スマッシュブラザーズ (Super Smash Bros)": ["大乱闘スマッシュブラザーズ", "Super Smash Bros.", "スマブラ"],
  "田所浩二": ["田所浩二", "Koji Tadokoro", "Kōji Tadokoro"],
  "電音部": ["電音部", "DEN-ON-BU", "DENONBU"],
  "電波人間のRPG (Denpa Men)": ["電波人間のRPG", "THE DENPA MEN", "電波人間", "Denpa Men"],
  "東方project": ["東方Project", "Touhou Project", "東方"],
  "頭文字D": ["頭文字D", "Initial D", "イニシャルD"],
  "崩壊：スターレイル": ["崩壊：スターレイル", "Honkai: Star Rail", "スターレイル", "スタレ"],
  "毛糸のカービィ (Kirby's Epic Yarn)": ["毛糸のカービィ", "Kirby’s Epic Yarn"],
  "妖怪ウォッチ (Yo-kai Watch)": ["妖怪ウォッチ", "YO-KAI WATCH"],
};

export function normalizeTag(value: string) {
  return value.trim().replace(/^#+/, "").normalize("NFKC").replace(/[’‘]/g, "'").toLowerCase();
}

const byName = new Map(Object.entries(names).map(([tag, labels]) => [normalizeTag(tag), labels]));
const byLabel = new Map(Object.values(names).flatMap(labels => labels.map(label => [normalizeTag(label), labels] as const)));

export function buildTagSuggestions(values: string[], definitions: TagDefinition[] = []): TagSuggestion[] {
  const overrides = new Map(definitions.map(definition => [normalizeTag(definition.name), definition.name_en.trim()]));
  const unique = new Map<string, string>();
  for (const value of values) {
    for (const raw of value.split(",")) {
      const name = raw.trim().replace(/^#+/, "");
      const key = normalizeTag(name);
      if (key && !unique.has(key)) unique.set(key, name);
    }
  }
  return [...unique].map(([key, name]) => {
    const [ja, en, ...aliases] = byName.get(key) ?? byLabel.get(key) ?? [name, name];
    const override = overrides.get(key);
    return { name, name_ja: ja, name_en: override || en, aliases: [ja, en, ...aliases] };
  });
}

export function tagSearchTerms(tag: TagSuggestion) {
  return [tag.name, tag.name_ja, tag.name_en, ...tag.aliases];
}

export function buildTagAliases(suggestions: TagSuggestion[]) {
  const aliases = new Map(suggestions.map(tag => [normalizeTag(tag.name), normalizeTag(tag.name)]));
  for (const tag of suggestions) {
    for (const label of tagSearchTerms(tag)) {
      const key = normalizeTag(label);
      if (key && !aliases.has(key)) aliases.set(key, normalizeTag(tag.name));
    }
  }
  return aliases;
}

export function tagSearchText(tags: string, suggestions: ReadonlyMap<string, TagSuggestion>) {
  return normalizeTag(tags.split(",").map(name => {
    const tag = suggestions.get(normalizeTag(name));
    return tag ? tagSearchTerms(tag).join(" ") : name;
  }).join(" "));
}
