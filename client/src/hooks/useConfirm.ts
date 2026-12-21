import { useContext } from "react";
import { ConfirmContext, type ConfirmFn } from "../context/confirmContext";

const fallback: ConfirmFn = async (options) => window.confirm(options.title);

export function useConfirm(): ConfirmFn {
  return useContext(ConfirmContext) ?? fallback;
}
