import type { ReactNode } from "react";
import { ChevronDown, ShieldCheck } from "lucide-react";

interface TechnicalExpanderProps {
  title?: string;
  children: ReactNode;
}

export function TechnicalExpander({
  title = "Technical & Compliance Info",
  children,
}: TechnicalExpanderProps) {
  return (
    <details className="tech-expander">
      <summary className="tech-expander-summary">
        <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
          <ShieldCheck size={16} />
          <span>{title}</span>
        </span>
        <ChevronDown size={16} className="tech-chevron" />
      </summary>
      <div className="tech-expander-body">{children}</div>
    </details>
  );
}
