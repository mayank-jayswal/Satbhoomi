import { getRiskDisplay } from "../utils/credit";

interface RiskGaugeProps {
  score: number | null;
  riskBand: string | null | undefined;
}

export function RiskGauge({ score, riskBand }: RiskGaugeProps) {
  const numeric = score ?? 0;
  const clamped = Math.max(0, Math.min(100, numeric));
  const risk = getRiskDisplay(riskBand);

  // Semicircle from 180deg (left) to 0deg (right)
  const angle = Math.PI - (clamped / 100) * Math.PI;
  const cx = 110;
  const cy = 98;
  const r = 74;
  const needleX = cx + r * Math.cos(angle);
  const needleY = cy - r * Math.sin(angle);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <svg width="220" height="118" viewBox="0 0 220 118" aria-label="Risk Score Gauge">
        {/* Green segment (0-34) */}
        <path
          d="M 28 98 A 82 82 0 0 1 73 25"
          fill="none"
          stroke="#16a34a"
          strokeWidth="16"
          strokeLinecap="round"
        />
        {/* Amber segment (35-69) */}
        <path
          d="M 80 22 A 82 82 0 0 1 140 22"
          fill="none"
          stroke="#d97706"
          strokeWidth="16"
        />
        {/* Red segment (70-100) */}
        <path
          d="M 147 25 A 82 82 0 0 1 192 98"
          fill="none"
          stroke="#dc2626"
          strokeWidth="16"
          strokeLinecap="round"
        />

        {/* Needle */}
        {score !== null && (
          <>
            <line
              x1={cx}
              y1={cy}
              x2={needleX}
              y2={needleY}
              stroke="#10241d"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <circle cx={cx} cy={cy} r="6" fill="#10241d" />
          </>
        )}

        <text
          x={cx}
          y={cy - 18}
          textAnchor="middle"
          fontSize="24"
          fontWeight="700"
          fill="#10241d"
        >
          {score !== null ? score : "—"}
        </text>
        <text x="26" y="114" fontSize="10" fill="#6c7d76" textAnchor="middle">
          0 Low
        </text>
        <text x="194" y="114" fontSize="10" fill="#6c7d76" textAnchor="middle">
          100 High
        </text>
      </svg>

      <span className={`badge ${risk.badgeClass}`} style={{ fontSize: "13px", padding: "5px 12px" }}>
        {risk.label}
      </span>
    </div>
  );
}
