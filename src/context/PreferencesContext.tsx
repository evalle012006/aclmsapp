import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { getPreference, setPreference } from "@/services/auth-storage";

// Same text-size setting as the passbook app (English only here: staff use the English web app).
export type TextSize = "normal" | "large" | "xlarge";

type Prefs = {
  ready: boolean;
  textSize: TextSize;
  setTextSize: (s: TextSize) => void;
};

const Ctx = createContext<Prefs | null>(null);

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [textSize, setTextSizeState] = useState<TextSize>("normal");

  useEffect(() => {
    (async () => {
      try {
        const s = await getPreference("textSize");
        if (s === "large" || s === "xlarge" || s === "normal") setTextSizeState(s);
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const setTextSize = useCallback((s: TextSize) => {
    setTextSizeState(s);
    void setPreference("textSize", s);
  }, []);

  const value = useMemo(() => ({ ready, textSize, setTextSize }), [ready, textSize, setTextSize]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePrefs(): Prefs {
  const v = useContext(Ctx);
  if (!v) throw new Error("usePrefs must be used inside PreferencesProvider");
  return v;
}
