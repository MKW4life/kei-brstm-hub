import { allGroups, type Slot, type SlotGroup } from "./packSlots.ts";

function scene(outputNormal: string, ja: string, en: string): Slot {
  return { id: outputNormal, ja, en, outputNormal, supportsLap3: false };
}

export const extraSceneGroups: SlotGroup[] = [
  {
    id: "start-scenes",
    ja: "スタート・イントロ",
    en: "Starts & intros",
    slots: [
      scene("o_Crs_In_Fan", "レースのコース紹介", "Race intro"),
      scene("o_Crs_In_Fan_battle", "バトルのステージ紹介", "Battle intro"),
      scene("o_Start32_fan", "レースのスタート", "Race countdown"),
      scene("o_Start2_32_fan", "タイムアタックのスタート", "Time Trial countdown"),
    ],
  },
  {
    id: "finish-scenes",
    ja: "フィニッシュのファンファーレ",
    en: "Finish fanfares",
    slots: [
      scene("o_FanfareGP1_only32", "レース1位", "Race first place"),
      scene("o_FanfareGP2_only32", "レース2〜5位", "Race places 2–5"),
      scene("o_FanfareGPdame_only32", "レース6位以下", "Race places 6 and below"),
    ],
  },
  {
    id: "battle-tt-scenes",
    ja: "バトル・タイムアタック結果",
    en: "Battle & Time Trial results",
    slots: [
      scene("o_FanfareTA1st_only32", "バトル勝利のファンファーレ", "Battle win fanfare"),
      scene("o_FanfareTA1st_32", "バトル勝利（トップ）の結果画面", "Battle win results (top player)"),
      scene("o_FanfareBTdraw_32", "バトル引き分けの結果画面", "Battle draw results"),
      scene("o_FanfareMIlose_only32", "バトル敗北・タイムアタック下位のファンファーレ", "Battle loss / lower Time Trial finish fanfare"),
      scene("o_FanfareMIlose_32", "バトル敗北・タイムアタック下位の結果画面", "Battle loss / lower Time Trial finish results"),
      scene("o_FanfareMIwin_only32", "タイムアタック上位のファンファーレ", "Upper Time Trial finish fanfare"),
      scene("o_FanfareMIwin_32", "タイムアタック上位の結果画面", "Upper Time Trial finish results"),
    ],
  },
  {
    id: "ceremony-scenes",
    ja: "表彰式・エンディング",
    en: "Award ceremonies & credits",
    slots: [
      scene("o_hyousyou_winningrun", "優勝時の表彰式", "First place ceremony"),
      scene("o_hyousyou_normal", "2位・3位の表彰式", "Second and third place ceremony"),
      scene("o_hyousyou_lose", "4位以下の結果演出", "Fourth place or lower ceremony"),
      scene("o_hyousyou_cut", "表彰式（短縮版）", "Short ceremony"),
      scene("o_Ending_PartA_32", "エンディング", "Credits"),
    ],
  },
  {
    id: "event-scenes",
    ja: "大会・解放",
    en: "Tournaments & unlocks",
    slots: [
      scene("o_Crs_In_Fan_mission", "大会のボス戦イントロ", "Tournament boss intro"),
      scene("n_BossMI_32", "ギャラクシーコロシアム", "Galaxy Colosseum"),
      scene("o_FanfareMIWinBoss_32", "ボス戦勝利（未使用）", "Boss victory (unused)"),
      scene("strm_me", "キャラクター・カップなどの解放", "Unlock fanfare"),
    ],
  },
];

export const labPackGroups = [...allGroups, ...extraSceneGroups];
