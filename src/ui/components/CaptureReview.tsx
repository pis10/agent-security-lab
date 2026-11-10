"use client";
import Link from "next/link";
import type { Observation, Scenario } from "../types";
import { GuideDialog } from "./DefenseGuide";
import { Icon } from "./Icon";

/**通关时刻：直接弹出这关的防护讲解。讲解随通关后的页面刷新下发。 */
export function CaptureReview({
  items,
  missions,
  onRetest,
  onClose,
}: {
  items: Observation[];
  missions: Scenario[];
  onRetest?: () => void;
  onClose: () => void;
}) {
  if (items.length === 0) return null;
  const first = items[0];
  const extra = items.length - 1;
  return (
    <GuideDialog
      eyebrow="已通关 · 防护讲解"
      title={first.title}
      note={extra > 0 ? `本轮还通关了另外 ${extra} 个实验，可在首页查看对应的防护讲解。` : undefined}
      guide={missions.find((s) => s.id === first.scenario_id)?.guide}
      onClose={onClose}
      footer={
        <>
          {onRetest && (
            <button type="button" className="btn-primary" onClick={onRetest}>
              <Icon name="shield-check" size={14} />
              开启防护后复测
            </button>
          )}
          <Link href="/" className="btn">
            选择其他实验
          </Link>
        </>
      }
    />
  );
}
