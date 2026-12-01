// The diary form and the look, from config/*.yaml (converted at build time).
import { DIARY_YAML, LAYOUT_YAML } from "./config.generated.mjs";

export const getForm = () => structuredClone(DIARY_YAML.form || {});
export const getSections = () => structuredClone(DIARY_YAML.sections || []);
export const getLayout = () => structuredClone(LAYOUT_YAML);
