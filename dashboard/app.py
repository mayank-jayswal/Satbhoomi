"""SatBhoomi Score + Raksha — Streamlit Officer Decision-Support Dashboard.

Implements all 9 officer workflows connected to the FastAPI REST backend via httpx:
1. Login (JWT stored in st.session_state)
2. Portfolio Dashboard
3. Plot Creation (+ minimal prototype consent capture)
4. Assessment (AgronomicRulesBaseline v2.0)
5. What-If Analysis (non-causal scenario exploration)
6. Monitoring & Replay (Raksha checkpoints + pydeck spatial map)
7. Alert Playbook (supportive officer actions)
8. Relief Report View (printable HTML referencing RBI 33% threshold as context only)
9. Farmer Summary Preview (template-based Gujarati & Hindi summaries)
"""

from __future__ import annotations

import html
import os
from datetime import datetime
from typing import Any

import httpx
import pandas as pd
import pydeck as pdk
import streamlit as st

API_BASE_URL = os.getenv("API_BASE_URL", "http://127.0.0.1:8000").rstrip("/")
SEASONS = ["2020-21", "2021-22", "2022-23", "2023-24", "2024-25"]


def _api_headers() -> dict[str, str]:
    token = st.session_state.get("jwt_token")
    return {"Authorization": f"Bearer {token}"} if token else {}


def api_request(
    method: str,
    path: str,
    *,
    json_body: dict[str, Any] | None = None,
    params: dict[str, Any] | None = None,
) -> tuple[bool, Any]:
    """Execute an HTTP request against the FastAPI backend and return (ok, payload_or_error)."""
    url = f"{API_BASE_URL}{path}"
    try:
        with httpx.Client(timeout=30.0) as client:
            resp = client.request(
                method,
                url,
                headers=_api_headers(),
                json=json_body,
                params=params,
            )
        if resp.status_code >= 400:
            try:
                detail = resp.json().get("detail", resp.text)
            except Exception:
                detail = resp.text
            if resp.status_code == 401 and st.session_state.get("jwt_token"):
                st.session_state.pop("jwt_token", None)
            return False, f"HTTP {resp.status_code}: {detail}"
        return True, resp.json()
    except httpx.HTTPError as exc:
        return False, f"Backend connection error ({url}): {exc}"


def _build_printable_relief_html(
    plot: dict[str, Any],
    assessment: dict[str, Any] | None,
    alerts: list[dict[str, Any]],
    season: str,
) -> str:
    """Generate a print-friendly HTML officer relief summary referencing RBI 33% context."""
    plot_code = html.escape(str(plot.get("plot_code", "N/A")))
    taluka = html.escape(str(plot.get("taluka", "Anand")))
    irr = html.escape(str(plot.get("irrigation_category", "N/A")))
    score_txt = (
        str(assessment.get("score"))
        if assessment and assessment.get("score") is not None
        else "N/A (insufficient_data)"
    )
    band_txt = html.escape(str(assessment.get("risk_band", "not_assessed"))) if assessment else "not_assessed"
    reasons_html = "".join(
        f"<li>{html.escape(r)}</li>"
        for r in (assessment.get("reasons", []) if assessment else ["No assessment executed yet."])
    )
    alert_rows = "".join(
        "<tr>"
        f"<td>{html.escape(str(a['checkpoint_date']))}</td>"
        f"<td>{html.escape(str(a['alert_type']))}</td>"
        f"<td>{html.escape(str(a['severity']))}</td>"
        f"<td>{html.escape(str(a['reason']))}</td>"
        f"<td>{html.escape(str(a['suggested_action']))}</td>"
        "</tr>"
        for a in alerts
        if a.get("alert_type") != "data_gap"
    )
    if not alert_rows:
        alert_rows = "<tr><td colspan='5'>No active Raksha stress alerts for this plot-season.</td></tr>"

    generated_at = datetime.now().strftime("%Y-%m-%d %H:%M")
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>SatBhoomi Officer Relief Context Report — {plot_code} ({html.escape(season)})</title>
<style>
  body {{ font-family: Arial, sans-serif; margin: 24px; color: #1f2937; line-height: 1.45; }}
  h1, h2 {{ color: #0f4c3a; margin-bottom: 6px; }}
  .banner {{ background: #fef3c7; border-left: 4px solid #d97706; padding: 10px 14px; margin: 14px 0; font-size: 13px; }}
  .meta-grid {{ display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin: 12px 0; }}
  .card {{ border: 1px solid #d1d5db; border-radius: 6px; padding: 10px; background: #f9fafb; }}
  table {{ width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }}
  th, td {{ border: 1px solid #d1d5db; padding: 8px; text-align: left; vertical-align: top; }}
  th {{ background: #e5e7eb; }}
  @media print {{
    body {{ margin: 10mm; }}
    .no-print {{ display: none; }}
  }}
</style>
</head>
<body>
  <div class="no-print" style="margin-bottom:12px;">
    <button onclick="window.print()">Print Report</button>
  </div>
  <h1>SatBhoomi Score + Raksha — Officer Decision-Support Relief Context</h1>
  <p><strong>Generated:</strong> {generated_at} | <strong>District:</strong> Anand, Gujarat | <strong>Crop:</strong> Rabi Wheat | <strong>Season:</strong> {html.escape(season)}</p>

  <div class="banner">
    <strong>Regulatory & Decision-Support Notice:</strong> Under RBI natural-calamity relief guidelines,
    a <strong>33% crop-loss threshold</strong> is referenced in official relief frameworks. This figure is
    included here <strong>strictly as contextual background</strong> and is <strong>NOT</strong> a crop-loss
    determination, yield audit, or automated loan approval/rejection/restructuring decision. Satellite NDVI
    declines measure vegetation proxy signals only. Final assessment remains with the bank officer and
    authorized state crop-cutting / revenue verification.
  </div>

  <div class="meta-grid">
    <div class="card"><strong>Plot Code (Synthetic)</strong><br/>{plot_code}</div>
    <div class="card"><strong>Taluka / Irrigation</strong><br/>{taluka} / {irr}</div>
    <div class="card"><strong>Coordinates / Area</strong><br/>{plot.get('latitude', 0):.4f}°N, {plot.get('longitude', 0):.4f}°E ({plot.get('plot_area_ha', 0)} ha)</div>
  </div>

  <h2>SatBhoomi Score v2.0 Summary</h2>
  <p><strong>Risk Band:</strong> {band_txt.upper()} | <strong>Heuristic Score:</strong> {score_txt} <em>(heuristic encoding; not a calibrated probability)</em></p>
  <ul>{reasons_html}</ul>

  <h2>Raksha Checkpoint Alerts (Dec 15 / Jan 15 / Jan 31)</h2>
  <table>
    <thead>
      <tr><th>Checkpoint</th><th>Type</th><th>Severity</th><th>Reason</th><th>Supportive Action</th></tr>
    </thead>
    <tbody>{alert_rows}</tbody>
  </table>
</body>
</html>"""


def _farmer_templates(plot_code: str, season: str, risk_band: str, reasons: list[str]) -> tuple[str, str]:
    """Return hard-coded Gujarati and Hindi template summaries (not user-reviewed)."""
    band_gu = {
        "low": "ઓછું જોખમ (Low)",
        "medium": "મધ્યમ જોખમ (Medium)",
        "high": "વધુ જોખમ (High)",
        "insufficient_data": "અપૂરતો ડેટા (Insufficient Data)",
    }.get(risk_band, risk_band)

    band_hi = {
        "low": "कम जोखिम (Low)",
        "medium": "मध्यम जोखिम (Medium)",
        "high": "उच्च जोखिम (High)",
        "insufficient_data": "अपर्याप्त डेटा (Insufficient Data)",
    }.get(risk_band, risk_band)

    reason_text = "; ".join(reasons) if reasons else "સામાન્ય અવલોકન"
    gujarati = (
        f"સતભૂમિ ખેડૂત સારાંશ (પ્રોટોટાઇપ ટેમ્પલેટ)\n"
        f"પ્લોટ કોડ: {plot_code} | રવિ મોસમ: {season}\n"
        f"પાક સ્થિતિ સૂચક: {band_gu}\n"
        f"મુખ્ય કારણો (અંગ્રેજી સિસ્ટમ નોંધ): {reason_text}\n"
        f"સૂચન: આ માત્ર સહાયક માહિતી છે. કોઈ પણ લોન નિર્ણય બેંક અધિકારી દ્વારા રૂબરૂ તપાસ બાદ લેવામાં આવશે. "
        f"જરૂર જણાય તો સિંચાઈ, પાક સંભાળ અને PMFBY વીમા અંગે બેંક અધિકારીનો સંપર્ક કરો."
    )
    hindi = (
        f"सतभूमि किसान सारांश (प्रोटोटाइप टेम्पलेट)\n"
        f"प्लॉट कोड: {plot_code} | रबी मौसम: {season}\n"
        f"फसल स्थिति संकेतक: {band_hi}\n"
        f"मुख्य कारण (सिस्टम नोट): {reason_text}\n"
        f"सुझाव: यह केवल सहायक निर्णय-समर्थन जानकारी है। कोई भी ऋण निर्णय बैंक अधिकारी द्वारा सत्यापन के बाद ही लिया जाएगा। "
        f"आवश्यकता होने पर सिंचाई जांच और फसल बीमा (PMFBY) सहायता के लिए बैंक अधिकारी से संपर्क करें।"
    )
    return gujarati, hindi


def render_login() -> None:
    """Workflow 1: JWT authentication."""
    st.title("SatBhoomi Score + Raksha")
    st.caption(
        "Explainable Satellite-Assisted Agricultural Credit Decision-Support Prototype "
        "(Rabi Wheat — Anand District, Gujarat)"
    )
    st.info(
        "Decision-Support Guardrail: This system assists human bank officers with pre-cutoff "
        "(<= Jan 31) agronomic signals and supportive monitoring. It never issues automated loan "
        "approval, rejection, or recovery actions."
    )

    with st.form("login_form"):
        username = st.text_input("Username", value="admin")
        password = st.text_input("Password", type="password")
        submitted = st.form_submit_button("Sign In")

    if submitted:
        ok, data = api_request(
            "POST",
            "/api/v1/auth/login",
            json_body={"username": username, "password": password},
        )
        if ok:
            st.session_state["jwt_token"] = data["access_token"]
            st.session_state["username"] = data["username"]
            st.session_state["role"] = data["role"]
            st.success(f"Signed in as {data['username']} ({data['role']}).")
            st.rerun()
        else:
            st.error(data)


def render_portfolio() -> list[dict[str, Any]]:
    """Workflow 2: Portfolio Dashboard."""
    st.header("Portfolio Dashboard")
    ok, plots = api_request("GET", "/api/v1/plots")
    if not ok:
        st.error(plots)
        return []

    if not plots:
        st.warning("No plots found in database. Run seed_db.py or create a synthetic plot.")
        return []

    df = pd.DataFrame(plots)
    col1, col2, col3, col4 = st.columns(4)
    col1.metric("Total Synthetic Plots", len(df))
    col2.metric("High-Risk Band Plots", int((df["latest_risk_band"] == "high").sum()))
    col3.metric("Medium-Risk Band Plots", int((df["latest_risk_band"] == "medium").sum()))
    col4.metric("Total Active Raksha Alerts", int(df["alert_count"].sum()))

    display_cols = [
        "id",
        "plot_code",
        "taluka",
        "irrigation_category",
        "plot_area_ha",
        "latest_risk_band",
        "latest_score",
        "alert_count",
        "last_assessment_at",
    ]
    st.dataframe(df[display_cols], use_container_width=True, hide_index=True)

    with st.expander("District Aggregate Context (Synthetic Anand Wheat Yield & APMC Note)"):
        y_ok, y_data = api_request("GET", "/api/v1/plots/context/district-yield")
        if y_ok:
            st.caption(y_data["notice"])
            st.dataframe(pd.DataFrame(y_data["records"]), use_container_width=True, hide_index=True)
    return plots


def render_plot_creation(plots: list[dict[str, Any]]) -> None:
    """Workflow 3: Synthetic Plot Creation & Minimal Prototype Consent UI."""
    st.header("Plot Creation (Synthetic Prototype Guard Active)")
    st.caption(
        "ALLOW_REAL_DATA=false blocks real farmer PII/identifiers. Only synthetic Anand centroids are accepted."
    )

    with st.form("create_plot_form"):
        c1, c2 = st.columns(2)
        plot_code = c1.text_input("Synthetic Plot Code", value=f"ANAND-SYN-{len(plots) + 1:02d}")
        taluka = c2.selectbox("Taluka", ["Anand", "Umreth", "Petlad", "Borsad", "Sojitra"])
        lat = c1.number_input("Latitude (°N)", value=22.5600, min_value=21.5, max_value=23.5, format="%.4f")
        lon = c2.number_input("Longitude (°E)", value=72.9500, min_value=72.0, max_value=74.0, format="%.4f")
        area_ha = c1.number_input("Plot Area (ha)", value=1.20, min_value=0.1, max_value=20.0, step=0.05)
        irrigation = c2.selectbox("Irrigation Category", ["rainfed", "tube_well", "canal"])
        insured = st.checkbox("PMFBY Insurance Indicator", value=True)
        submitted = st.form_submit_button("Create Synthetic Plot")

    if submitted:
        ok, resp = api_request(
            "POST",
            "/api/v1/plots",
            json_body={
                "plot_code": plot_code,
                "taluka": taluka,
                "latitude": lat,
                "longitude": lon,
                "plot_area_ha": area_ha,
                "irrigation_category": irrigation,
                "insurance_indicator": 1 if insured else 0,
                "is_synthetic": True,
            },
        )
        if ok:
            st.success(f"Created plot {resp['plot_code']} (ID {resp['id']}).")
        else:
            st.error(resp)

    st.subheader("Prototype Farmer Consent Lifecycle (Minimal UI)")
    if plots:
        plot_map = {f"{p['plot_code']} ({p['taluka']})": p["id"] for p in plots}
        with st.form("consent_form"):
            selected_label = st.selectbox("Plot", list(plot_map.keys()))
            c_status = st.selectbox("Consent Status", ["granted", "revoked", "pending"])
            notes = st.text_input("Officer Notes", value="Prototype synthetic consent verification")
            c_sub = st.form_submit_button("Record Consent")
        if c_sub:
            ok, c_resp = api_request(
                "POST",
                "/api/v1/plots/consent",
                json_body={
                    "plot_id": plot_map[selected_label],
                    "consent_status": c_status,
                    "notes": notes,
                },
            )
            if ok:
                st.success(f"Recorded consent status '{c_resp['consent_status']}'.")
            else:
                st.error(c_resp)


def render_assessment(plots: list[dict[str, Any]]) -> None:
    """Workflow 4: Deterministic Pre-Cutoff Assessment."""
    st.header("SatBhoomi Score v2.0 Assessment")
    st.caption("Model: `satbhoomi-rules-v2.0-relative-20261114` | Features restricted strictly to Nov 1 – Jan 31.")
    if not plots:
        st.warning("No plots available.")
        return

    plot_map = {f"{p['plot_code']} — {p['taluka']} ({p['irrigation_category']})": p for p in plots}
    c1, c2, c3 = st.columns([2, 1, 1])
    selected_label = c1.selectbox("Select Plot", list(plot_map.keys()))
    season = c2.selectbox("Rabi Season", SEASONS, index=len(SEASONS) - 1)
    use_live = c3.checkbox("Query Live STAC/Weather if Uncached", value=False)

    plot = plot_map[selected_label]
    if st.button("Run Rules Assessment", type="primary"):
        ok, res = api_request(
            "POST",
            "/api/v1/assessments/run",
            json_body={
                "plot_id": plot["id"],
                "season": season,
                "use_live_connectors": use_live,
            },
        )
        if ok:
            st.session_state["last_assessment"] = res
            st.session_state["last_assessment_plot"] = plot
        else:
            st.error(res)

    res = st.session_state.get("last_assessment")
    if res and res.get("plot_id") == plot["id"] and res.get("season") == season:
        m1, m2, m3 = st.columns(3)
        m1.metric("Risk Band", str(res["risk_band"]).upper())
        m2.metric("Heuristic Score", res["score"] if res["score"] is not None else "N/A")
        m3.metric("Model Identifier", res["model_version"])
        st.warning(res["decision_support_notice"])

        st.subheader("Plain-Language Reasons")
        for r in res["reasons"]:
            st.write(f"- {r}")

        st.subheader("Frozen Pre-Cutoff Feature Snapshot (<= Jan 31)")
        st.json(res["features"])


def render_what_if(plots: list[dict[str, Any]]) -> None:
    """Workflow 5: Non-Causal What-If Scenario Explorer."""
    st.header("What-If Scenario Analysis")
    st.warning(
        "Non-Causal Notice: Adjusting inputs re-evaluates deterministic rules under officer scenario "
        "assumptions. Differences from the observed baseline are NOT causal yield or default estimates."
    )
    if not plots:
        st.warning("No plots available.")
        return

    plot_map = {f"{p['plot_code']} ({p['irrigation_category']})": p for p in plots}
    c1, c2 = st.columns(2)
    selected_label = c1.selectbox("Plot", list(plot_map.keys()), key="whatif_plot")
    season = c2.selectbox("Rabi Season", SEASONS[1:], index=len(SEASONS[1:]) - 1, key="whatif_season")
    plot = plot_map[selected_label]

    snap_ok, snap = api_request("GET", f"/api/v1/assessments/{plot['id']}/snapshot/{season}")
    base_features = snap["features"] if snap_ok else {}

    st.subheader("Direct Observed Features vs. Scenario Assumptions")
    if base_features:
        st.caption(
            f"Observed pre-cutoff NDVI mean: {base_features.get('pre_cutoff_ndvi_mean')} | "
            f"Observed rainfall total: {base_features.get('pre_cutoff_rainfall_total')} mm | "
            f"Observed irrigation: {base_features.get('irrigation_category')}"
        )

    with st.form("what_if_form"):
        s1, s2 = st.columns(2)
        ndvi_override = s1.slider(
            "Assumed Pre-Cutoff NDVI Mean",
            min_value=0.05,
            max_value=0.85,
            value=float(base_features.get("pre_cutoff_ndvi_mean") or 0.42),
            step=0.01,
        )
        rain_total_override = s2.number_input(
            "Assumed Pre-Cutoff Rainfall Total (mm)",
            min_value=0.0,
            max_value=500.0,
            value=float(base_features.get("pre_cutoff_rainfall_total") or 5.0),
        )
        rain_deficit_override = s1.number_input(
            "Assumed Rainfall Deficit (mm)",
            min_value=-100.0,
            max_value=200.0,
            value=float(base_features.get("pre_cutoff_rainfall_deficit") or 8.0),
        )
        price_vol_override = s2.number_input(
            "Assumed APMC Price Volatility (INR std)",
            min_value=0.0,
            max_value=1000.0,
            value=float(base_features.get("pre_cutoff_price_volatility") or 40.0),
        )
        irr_options = ["rainfed", "tube_well", "canal"]
        default_irr = base_features.get("irrigation_category", plot["irrigation_category"])
        irr_override = st.selectbox(
            "Assumed Irrigation Category",
            irr_options,
            index=irr_options.index(default_irr) if default_irr in irr_options else 0,
        )
        submitted = st.form_submit_button("Run What-If Scenario")

    if submitted:
        ok, res = api_request(
            "POST",
            "/api/v1/assessments/what-if",
            json_body={
                "plot_id": plot["id"],
                "season": season,
                "overrides": {
                    "pre_cutoff_ndvi_mean": ndvi_override,
                    "pre_cutoff_rainfall_total": rain_total_override,
                    "pre_cutoff_rainfall_deficit": rain_deficit_override,
                    "pre_cutoff_price_volatility": price_vol_override,
                    "irrigation_category": irr_override,
                },
            },
        )
        if ok:
            st.info(res.get("non_causal_notice"))
            c_a, c_b = st.columns(2)
            c_a.metric("Scenario Risk Band", str(res["risk_band"]).upper())
            c_b.metric("Scenario Heuristic Score", res["score"] if res["score"] is not None else "N/A")
            for r in res["reasons"]:
                st.write(f"- {r}")
            st.json({"scenario_assumptions": res["scenario_overrides"], "evaluated_features": res["features"]})
        else:
            st.error(res)


def render_monitoring_replay(plots: list[dict[str, Any]]) -> None:
    """Workflow 6: Raksha Checkpoint Replay & Spatial Map."""
    st.header("Monitoring & Raksha Checkpoint Replay")
    st.caption("Checkpoints evaluated: December 15, January 15, and January 31.")

    c1, c2 = st.columns([2, 1])
    season_choice = c1.selectbox("Season Scope", ["ALL SEASONS"] + SEASONS)
    if c2.button("Run Raksha Replay", type="primary"):
        payload: dict[str, Any] = {"replace_existing": True}
        if season_choice != "ALL SEASONS":
            payload["season"] = season_choice
        ok, summary = api_request("POST", "/api/v1/raksha/replay", json_body=payload)
        if ok:
            st.success(
                f"Evaluated {summary['plots_evaluated']} plot(s) across "
                f"{', '.join(summary['seasons_evaluated'])}. "
                f"Generated {summary['total_alerts']} record(s): {summary['counts_by_type']}"
            )
        else:
            st.error(summary)

    params: dict[str, Any] = {}
    if season_choice != "ALL SEASONS":
        params["season"] = season_choice
    ok, alerts = api_request("GET", "/api/v1/raksha/alerts", params=params)
    if not ok:
        st.error(alerts)
        return

    if alerts:
        adf = pd.DataFrame(alerts)
        non_gap = adf[adf["alert_type"] != "data_gap"]
        st.write(f"Showing **{len(adf)}** total records (**{len(non_gap)}** stress alerts, **{len(adf) - len(non_gap)}** data-gap notices).")

        # Spatial visualization of Anand plots & alert severity using pydeck.
        if plots:
            sev_rank = {"high": 3, "medium": 2, "low": 1, "info": 0}
            max_sev_by_plot: dict[int, int] = {}
            cnt_by_plot: dict[int, int] = {}
            for a in alerts:
                if a["alert_type"] == "data_gap":
                    continue
                pid = a["plot_id"]
                cnt_by_plot[pid] = cnt_by_plot.get(pid, 0) + 1
                max_sev_by_plot[pid] = max(max_sev_by_plot.get(pid, 0), sev_rank.get(a["severity"], 0))

            map_rows = []
            for p in plots:
                rk = max_sev_by_plot.get(p["id"], 0)
                color = (
                    [220, 38, 38, 200] if rk >= 3 else
                    [245, 158, 11, 200] if rk == 2 else
                    [59, 130, 246, 200] if rk == 1 else
                    [16, 185, 129, 180]
                )
                map_rows.append(
                    {
                        "plot_code": p["plot_code"],
                        "taluka": p["taluka"],
                        "lat": p["latitude"],
                        "lon": p["longitude"],
                        "alerts": cnt_by_plot.get(p["id"], 0),
                        "color": color,
                    }
                )
            mdf = pd.DataFrame(map_rows)
            layer = pdk.Layer(
                "ScatterplotLayer",
                data=mdf,
                get_position="[lon, lat]",
                get_fill_color="color",
                get_radius=450,
                pickable=True,
            )
            view_state = pdk.ViewState(latitude=22.56, longitude=72.95, zoom=10.2)
            st.pydeck_chart(
                pdk.Deck(
                    layers=[layer],
                    initial_view_state=view_state,
                    tooltip={"text": "{plot_code} ({taluka})\nActive Alerts: {alerts}"},
                )
            )

        st.dataframe(
            adf[["plot_code", "season", "checkpoint_date", "alert_type", "severity", "reason"]],
            use_container_width=True,
            hide_index=True,
        )
    else:
        st.info("No alerts recorded for the selected filter. Click 'Run Raksha Replay' above.")


def render_playbook() -> None:
    """Workflow 7: Supportive Officer Alert Playbook."""
    st.header("Alert Playbook — Supportive Officer Actions")
    st.caption("Every Raksha alert pairs a verifiable check with supportive farmer outreach — never punitive recovery.")
    ok, alerts = api_request("GET", "/api/v1/raksha/alerts")
    if not ok:
        st.error(alerts)
        return

    stress_alerts = [a for a in alerts if a["alert_type"] != "data_gap"]
    if not stress_alerts:
        st.info("No active stress alerts yet. Run Raksha Replay to generate checkpoint alerts.")
        return

    type_filter = st.multiselect(
        "Filter Alert Types",
        ["crop_health", "rainfall_deficit", "market_price"],
        default=["crop_health", "rainfall_deficit", "market_price"],
    )
    filtered = [a for a in stress_alerts if a["alert_type"] in type_filter]
    for a in filtered[:50]:
        badge = f"[{a['severity'].upper()}] {a['plot_code']} | {a['season']} | {a['checkpoint_date']} — {a['alert_type']}"
        with st.expander(badge):
            st.write(f"**Signal:** {a['reason']}")
            st.success(f"**Recommended Supportive Action:** {a['suggested_action']}")


def render_relief_report(plots: list[dict[str, Any]]) -> None:
    """Workflow 8: Print-Friendly HTML Relief Context Report."""
    st.header("Relief Report View (Printable HTML)")
    st.caption(
        "References the RBI 33% crop-loss threshold strictly as regulatory context — never as an automated determination."
    )
    if not plots:
        st.warning("No plots available.")
        return

    plot_map = {f"{p['plot_code']} ({p['taluka']})": p for p in plots}
    c1, c2 = st.columns(2)
    selected_label = c1.selectbox("Plot", list(plot_map.keys()), key="relief_plot")
    season = c2.selectbox("Season", SEASONS, index=len(SEASONS) - 1, key="relief_season")
    plot = plot_map[selected_label]

    _, assessments = api_request(
        "GET",
        "/api/v1/assessments",
        params={"plot_id": plot["id"], "season": season},
    )
    _, alerts = api_request(
        "GET",
        "/api/v1/raksha/alerts",
        params={"plot_id": plot["id"], "season": season},
    )
    non_whatif = [a for a in (assessments or []) if not a.get("is_what_if")]
    latest_assessment = non_whatif[0] if non_whatif else None

    report_html = _build_printable_relief_html(
        plot=plot,
        assessment=latest_assessment,
        alerts=alerts if isinstance(alerts, list) else [],
        season=season,
    )
    st.download_button(
        label="Download Printable HTML Report",
        data=report_html,
        file_name=f"satbhoomi_relief_{plot['plot_code']}_{season}.html",
        mime="text/html",
    )
    st.components.v1.html(report_html, height=580, scrolling=True)


def render_farmer_summary(plots: list[dict[str, Any]]) -> None:
    """Workflow 9: Template-Based Farmer Summary in Gujarati and Hindi."""
    st.header("Farmer Summary Preview (Gujarati & Hindi)")
    st.info(
        "Template Notice: Summaries below are hard-coded deterministic templates for prototype "
        "demonstration and have NOT yet undergone formal farmer comprehension or linguistic user review."
    )
    if not plots:
        st.warning("No plots available.")
        return

    plot_map = {f"{p['plot_code']} ({p['taluka']})": p for p in plots}
    c1, c2 = st.columns(2)
    selected_label = c1.selectbox("Plot", list(plot_map.keys()), key="farmer_plot")
    season = c2.selectbox("Season", SEASONS, index=len(SEASONS) - 1, key="farmer_season")
    plot = plot_map[selected_label]

    ok, assessments = api_request(
        "GET",
        "/api/v1/assessments",
        params={"plot_id": plot["id"], "season": season},
    )
    non_whatif = [a for a in (assessments if ok else []) if not a.get("is_what_if")]
    if non_whatif:
        band = non_whatif[0]["risk_band"]
        reasons = non_whatif[0]["reasons"]
    else:
        band = "insufficient_data"
        reasons = ["No baseline assessment run yet for this season."]

    gu_text, hi_text = _farmer_templates(plot["plot_code"], season, band, reasons)
    col_gu, col_hi = st.columns(2)
    col_gu.subheader("ગુજરાતી (Gujarati Template)")
    col_gu.text_area("Gujarati Preview", gu_text, height=220)
    col_hi.subheader("हिन्दी (Hindi Template)")
    col_hi.text_area("Hindi Preview", hi_text, height=220)


def main() -> None:
    """Streamlit multipage officer dashboard entrypoint."""
    st.set_page_config(
        page_title="SatBhoomi Score + Raksha",
        page_icon="🌾",
        layout="wide",
    )

    if not st.session_state.get("jwt_token"):
        render_login()
        return

    with st.sidebar:
        st.title("SatBhoomi v2.0")
        st.write(f"Officer: **{st.session_state.get('username')}** (`{st.session_state.get('role')}`)")
        workflow = st.radio(
            "Workflows",
            [
                "Portfolio Dashboard",
                "Plot Creation",
                "Assessment",
                "What-If Analysis",
                "Monitoring & Replay",
                "Alert Playbook",
                "Relief Report View",
                "Farmer Summary Preview",
            ],
        )
        if st.button("Sign Out"):
            st.session_state.clear()
            st.rerun()

    ok, plots = api_request("GET", "/api/v1/plots")
    plots_list = plots if ok and isinstance(plots, list) else []

    if workflow == "Portfolio Dashboard":
        render_portfolio()
    elif workflow == "Plot Creation":
        render_plot_creation(plots_list)
    elif workflow == "Assessment":
        render_assessment(plots_list)
    elif workflow == "What-If Analysis":
        render_what_if(plots_list)
    elif workflow == "Monitoring & Replay":
        render_monitoring_replay(plots_list)
    elif workflow == "Alert Playbook":
        render_playbook()
    elif workflow == "Relief Report View":
        render_relief_report(plots_list)
    elif workflow == "Farmer Summary Preview":
        render_farmer_summary(plots_list)


if __name__ == "__main__":
    main()
