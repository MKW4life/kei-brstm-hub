export type Slot = {
  id: string;
  ja: string;
  en: string;
  outputNormal: string;
  supportsLap3: boolean;
  assignmentKey?: string;
  icon?: string;
};

export type SlotGroup = {
  id: string;
  ja: string;
  en: string;
  icon?: string;
  toolIcon?: boolean;
  slots: Slot[];
};

export const raceGroups: SlotGroup[] = [
  {
    id: "mushroom",
    ja: "キノコカップ",
    en: "Mushroom Cup",
    icon: "/pack-icons/65px-MKW_Mushroom_Cup_Icon.webp",
    slots: [
      { id: "luigi", ja: "ルイージサーキット", en: "Luigi Circuit", outputNormal: "n_circuit32_n", supportsLap3: true, assignmentKey: "shared-n-circuit32" },
      { id: "moo", ja: "モーモーカントリー", en: "Moo Moo Meadows", outputNormal: "n_farm_n", supportsLap3: true },
      { id: "gorge", ja: "キノコキャニオン", en: "Mushroom Gorge", outputNormal: "n_kinoko_n", supportsLap3: true },
      { id: "factory", ja: "キノピオファクトリー", en: "Toad's Factory", outputNormal: "STRM_N_FACTORY_N", supportsLap3: true },
    ],
  },
  {
    id: "flower",
    ja: "フラワーカップ",
    en: "Flower Cup",
    icon: "/pack-icons/65px-MKW_Flower_Cup_Icon.webp",
    slots: [
      { id: "mario", ja: "マリオサーキット", en: "Mario Circuit", outputNormal: "n_circuit32_n", supportsLap3: true, assignmentKey: "shared-n-circuit32" },
      { id: "mall", ja: "ココナッツモール", en: "Coconut Mall", outputNormal: "n_shopping32_n", supportsLap3: true },
      { id: "summit", ja: "DK スノーボードクロス", en: "DK Summit", outputNormal: "n_snowboard32_n", supportsLap3: true },
      { id: "mine", ja: "ワリオこうざん", en: "Wario's Gold Mine", outputNormal: "STRM_N_TRUCK_N", supportsLap3: true },
    ],
  },
  {
    id: "star",
    ja: "スターカップ",
    en: "Star Cup",
    icon: "/pack-icons/65px-MKW_Star_Cup_Icon.webp",
    slots: [
      { id: "daisy", ja: "デイジーサーキット", en: "Daisy Circuit", outputNormal: "n_daisy32_n", supportsLap3: true },
      { id: "cape", ja: "ノコノコみさき", en: "Koopa Cape", outputNormal: "STRM_N_WATER_N", supportsLap3: true },
      { id: "treeway", ja: "メイプルツリーハウス", en: "Maple Treeway", outputNormal: "n_maple_n", supportsLap3: true },
      { id: "volcano", ja: "グラグラかざん", en: "Grumble Volcano", outputNormal: "n_volcano32_n", supportsLap3: true },
    ],
  },
  {
    id: "special",
    ja: "スペシャルカップ",
    en: "Special Cup",
    icon: "/pack-icons/65px-MKW_Special_Cup_Icon.webp",
    slots: [
      { id: "ruins", ja: "カラカラいせき", en: "Dry Dry Ruins", outputNormal: "STRM_N_DESERT_N", supportsLap3: true },
      { id: "highway", ja: "ムーンリッジ&ハイウェイ", en: "Moonview Highway", outputNormal: "STRM_N_RIDGEHIGHWAY_N", supportsLap3: true },
      { id: "bc", ja: "クッパキャッスル", en: "Bowser's Castle", outputNormal: "STRM_N_KOOPA_N", supportsLap3: true },
      { id: "rr", ja: "レインボーロード", en: "Rainbow Road", outputNormal: "n_Rainbow32_n", supportsLap3: true },
    ],
  },
  {
    id: "shell",
    ja: "こうらカップ",
    en: "Shell Cup",
    icon: "/pack-icons/65px-MKW_Shell_Cup_Icon.webp",
    slots: [
      { id: "gcnbeach", ja: "GC ピーチビーチ", en: "GCN Peach Beach", outputNormal: "r_gc_beach32_n", supportsLap3: true },
      { id: "yoshi", ja: "DS ヨッシーフォールズ", en: "DS Yoshi Falls", outputNormal: "r_ds_jungle32_n", supportsLap3: true },
      { id: "ghost", ja: "SFC おばけぬま2", en: "SNES Ghost Valley 2", outputNormal: "r_sfc_obake32_n", supportsLap3: true },
      { id: "raceway", ja: "64 マリオサーキット", en: "N64 Mario Raceway", outputNormal: "r_64_circuit32_n", supportsLap3: true },
    ],
  },
  {
    id: "banana",
    ja: "バナナカップ",
    en: "Banana Cup",
    icon: "/pack-icons/65px-MKW_Banana_Cup_Icon.webp",
    slots: [
      { id: "sherbet", ja: "64 シャーベットランド", en: "N64 Sherbet Land", outputNormal: "r_64_sherbet32_n", supportsLap3: true },
      { id: "shyguy", ja: "GBA ヘイホービーチ", en: "GBA Shy Guy Beach", outputNormal: "r_agb_beach32_n", supportsLap3: true },
      { id: "delfino", ja: "DS モンテタウン", en: "DS Delfino Square", outputNormal: "r_ds_town32_n", supportsLap3: true },
      { id: "waluigi", ja: "GC ワルイージスタジアム", en: "GCN Waluigi Stadium", outputNormal: "r_gc_stadium32_n", supportsLap3: true },
    ],
  },
  {
    id: "leaf",
    ja: "このはカップ",
    en: "Leaf Cup",
    icon: "/pack-icons/65px-MKW_Leaf_Cup_Icon.webp",
    slots: [
      { id: "desert", ja: "DS サンサンさばく", en: "DS Desert Hills", outputNormal: "r_ds_desert32_n", supportsLap3: true },
      { id: "gba-bc", ja: "GBA クッパキャッスル3", en: "GBA Bowser Castle 3", outputNormal: "r_agb_kuppa32_n", supportsLap3: true },
      { id: "parkway", ja: "64 DK ジャングルパーク", en: "N64 DK's Jungle Parkway", outputNormal: "r_64_jungle32_n", supportsLap3: true },
      { id: "gcn-mario", ja: "GC マリオサーキット", en: "GCN Mario Circuit", outputNormal: "r_gc_circuit32_n", supportsLap3: true },
    ],
  },
  {
    id: "lightning",
    ja: "サンダーカップ",
    en: "Lightning Cup",
    icon: "/pack-icons/65px-MKW_Lightning_Cup_Icon.webp",
    slots: [
      { id: "snes-mario", ja: "SFC マリオサーキット3", en: "SNES Mario Circuit 3", outputNormal: "r_sfc_circuit32_n", supportsLap3: true },
      { id: "gardens", ja: "DS ピーチガーデン", en: "DS Peach Gardens", outputNormal: "r_ds_garden32_n", supportsLap3: true },
      { id: "mountain", ja: "GC DK マウンテン", en: "GCN DK Mountain", outputNormal: "r_gc_mountain32_n", supportsLap3: true },
      { id: "n64-bc", ja: "64 クッパキャッスル", en: "N64 Bowser's Castle", outputNormal: "r_64_kuppa32_n", supportsLap3: true },
    ],
  },
];

export const battleGroups: SlotGroup[] = [
  {
    id: "battle-wii",
    ja: "Wii ステージ",
    en: "Wii Stages",
    icon: "/pack-icons/65px-MKW_Wii_Stages_Icon.webp",
    slots: [
      { id: "block", ja: "ブロックひろば", en: "Block Plaza", outputNormal: "n_block_n", supportsLap3: true },
      { id: "venice", ja: "アクアリゾート", en: "Delfino Pier", outputNormal: "n_venice_n", supportsLap3: true },
      { id: "skate", ja: "ファンキースタジアム", en: "Funky Stadium", outputNormal: "n_skate_n", supportsLap3: true },
      { id: "casino", ja: "ワンワンルーレット", en: "Chain Chomp Wheel", outputNormal: "n_casino_n", supportsLap3: true },
      { id: "ryuusa", ja: "ドッスンさばく", en: "Thwomp Desert", outputNormal: "n_ryuusa_n", supportsLap3: true },
    ],
  },
  {
    id: "battle-retro",
    ja: "レトロステージ",
    en: "Retro Stages",
    icon: "/pack-icons/65px-MKW_Retro_Stages_Icon.webp",
    slots: [
      { id: "sfc-battle", ja: "SFC バトルコース4", en: "SNES Battle Course 4", outputNormal: "r_sfc_battle_n", supportsLap3: true },
      { id: "gba-battle", ja: "GBA バトルコース3", en: "GBA Battle Course 3", outputNormal: "r_agb_battle_n", supportsLap3: true },
      { id: "n64-battle", ja: "64 まてんろう", en: "N64 Skyscraper", outputNormal: "r_64_battle_n", supportsLap3: true },
      { id: "gcn-battle", ja: "GC クッキーランド", en: "GCN Cookie Land", outputNormal: "r_GC_Battle32_n", supportsLap3: true },
      { id: "ds-battle", ja: "DS ゆうやみハウス", en: "DS Twilight House", outputNormal: "r_ds_battle_n", supportsLap3: true },
    ],
  },
];

export const optionGroups: SlotGroup[] = [
  {
    id: "options",
    ja: "オプション・ファンファーレ",
    en: "Options & Fanfares",
    toolIcon: true,
    slots: [
      { id: "option", ja: "オプション", en: "Options", outputNormal: "o_Option_32", supportsLap3: false },
      { id: "wifi-wait", ja: "Wi-Fi 観戦中・タイムアタックのリプレイ", en: "Wi-Fi spectator / Time Trial replay", outputNormal: "o_Wi-Fi_waiting32", supportsLap3: false },
      { id: "wifi-intro", ja: "3、2、1の音に入る前のイントロ (Wi-Fi)", en: "Wi-Fi pre-countdown intro", outputNormal: "o_Crs_In_Fan_Wifi", supportsLap3: false },
      { id: "first", ja: "レースで1位を獲得した時", en: "1st place fanfare", outputNormal: "o_FanfareGP1_32", supportsLap3: false, icon: "/pack-icons/1stMKW.webp" },
      { id: "upper", ja: "レースで上位を取得した時", en: "Upper-place fanfare", outputNormal: "o_FanfareGP2_32", supportsLap3: false, icon: "/pack-icons/120px-6thMKW.webp" },
      { id: "lower", ja: "レースで下位になった時", en: "Lower-place fanfare", outputNormal: "o_FanfareGPdame_32", supportsLap3: false, icon: "/pack-icons/120px-12thMKW.webp" },
    ],
  },
];

export const allGroups = [...raceGroups, ...battleGroups, ...optionGroups];

export function assignmentKey(slot: Slot) {
  return slot.assignmentKey || slot.id;
}
