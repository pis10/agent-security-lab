import { NotFoundError } from "../core/errors.ts";
import { createChallenge } from "./challenge/index.ts";
import type { ActivityFactory } from "./module.ts";

const MODULES: Record<string, ActivityFactory> = { challenge: createChallenge };
export function activityModule(type: string): ActivityFactory {
  const factory = MODULES[type];
  if (!factory) throw new NotFoundError("该活动类型未启用");
  return factory;
}
