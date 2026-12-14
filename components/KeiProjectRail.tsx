"use client";

import { useState } from "react";
import Link from "next/link";
import styles from "./KeiProjectRail.module.css";

type KeiProjectRailProps = {
  // Kept for compatibility with older admin/public calls.
  inline?: boolean;
  volume?: number;
  onVolumeChange?: (volume: number) => void;
  showVolume?: boolean;
};

const projectsBase = (process.env.NEXT_PUBLIC_KEI_PROJECTS_URL?.trim() ||
  "https://kei-projects.kei-projects.workers.dev").replace(/\/+$/, "");

export default function KeiProjectRail({ inline }: KeiProjectRailProps) {
  const [projectsOpen, setProjectsOpen] = useState(false);

  return (
    <aside className={inline ? styles.inline : styles.rail} aria-label="Kei Projects">
      <div className={styles.projectArea}>
        <button
          className={styles.projectButton}
          type="button"
          onClick={() => setProjectsOpen((current) => !current)}
          aria-expanded={projectsOpen}
        >
          Kei Projects
        </button>

        {projectsOpen && (
          <div className={styles.projectPanel}>
            <a className={styles.projectItem} href={projectsBase + "/"}>
              Kei Projects ホーム
            </a>

            <Link className={styles.projectItem} href="/music">
              Kei BRSTM Hub
            </Link>

            <a className={styles.projectItem} href={projectsBase + "/lounge"}>
              Kei Lounge Card
            </a>

            <a className={styles.projectItem} href={projectsBase + "/table"}>Table Overlay</a>
            <a className={styles.projectItem} href={projectsBase + "/anime/"}>アニメ評価</a>
          </div>
        )}
      </div>
    </aside>
  );
}
