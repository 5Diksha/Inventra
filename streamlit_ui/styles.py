from __future__ import annotations

import html
import plotly.graph_objects as go
import streamlit as st

PALETTES = {
    "beige-cream": {
        "label": "Beige & Cream",
        "bg_grad": "linear-gradient(135deg, #F5EDE0 0%, #FAF6EE 55%, #EEE3D3 100%)",
        "sidebar_bg": "#F4EBDC",
        "card_bg": "rgba(253, 249, 242, 0.92)",
        "subpanel_bg": "rgba(241, 231, 216, 0.84)",
        "border": "rgba(139, 108, 76, 0.24)",
        "ink": "#3B2818",
        "heading": "#7C4924",
        "ink_muted": "#7D6249",
        "accent": "#8F5A32",
        "accent_soft": "#B38253",
        "gold": "#A97D2E",
        "sage": "#5B7350",
        "terracotta": "#B66448",
        "is_dark": False,
        "chart_series": ["#B38253", "#A97D2E", "#B66448", "#5B7350", "#7C5234", "#C29648"],
    },
    "camel-mocha": {
        "label": "Camel & Mocha",
        "bg_grad": "linear-gradient(135deg, #EAD9C4 0%, #E1CCB2 55%, #EFE2D1 100%)",
        "sidebar_bg": "#E7D4BC",
        "card_bg": "rgba(248, 238, 224, 0.92)",
        "subpanel_bg": "rgba(231, 211, 186, 0.86)",
        "border": "rgba(110, 74, 44, 0.28)",
        "ink": "#5A2B14",
        "heading": "#9C4520",
        "ink_muted": "#8A5638",
        "accent": "#8B4320",
        "accent_soft": "#A8663B",
        "gold": "#9E7227",
        "sage": "#546B48",
        "terracotta": "#AC5A40",
        "is_dark": False,
        "chart_series": ["#8F603B", "#9E7227", "#AC5A40", "#546B48", "#6A4226", "#C29648"],
    },
    "coffee-chocolate": {
        "label": "Coffee & Chocolate",
        "bg_grad": "linear-gradient(135deg, #1A110C 0%, #241812 55%, #2F2017 100%)",
        "sidebar_bg": "#241912",
        "card_bg": "rgba(48, 33, 24, 0.94)",
        "subpanel_bg": "rgba(63, 44, 32, 0.88)",
        "border": "rgba(215, 184, 146, 0.22)",
        "ink": "#F6EDE0",
        "heading": "#E8BA7E",
        "ink_muted": "#CCB59C",
        "accent": "#CFA06C",
        "accent_soft": "#D9B791",
        "gold": "#DDB363",
        "sage": "#92AC7E",
        "terracotta": "#DC8465",
        "is_dark": True,
        "chart_series": ["#CFA06C", "#DDB363", "#DC8465", "#92AC7E", "#D9B791", "#B38253"],
    },
    "ivory-taupe": {
        "label": "Ivory & Warm Taupe",
        "bg_grad": "linear-gradient(135deg, #FAF8F4 0%, #F1ECE3 55%, #E7DFD3 100%)",
        "sidebar_bg": "#F2EDE4",
        "card_bg": "rgba(255, 253, 249, 0.94)",
        "subpanel_bg": "rgba(236, 229, 219, 0.84)",
        "border": "rgba(118, 106, 94, 0.24)",
        "ink": "#3A3734",
        "heading": "#5C524B",
        "ink_muted": "#7A7169",
        "accent": "#6B5E53",
        "accent_soft": "#9D836A",
        "gold": "#A77F36",
        "sage": "#5A7056",
        "terracotta": "#B5684F",
        "is_dark": False,
        "chart_series": ["#7B6756", "#A77F36", "#B5684F", "#5A7056", "#9D836A", "#C29648"],
    },
}


def apply_earthy_theme(palette_key: str) -> None:
    p = PALETTES.get(palette_key, PALETTES["beige-cream"])
    btn_text = "#1B110B" if p["is_dark"] else "#FFFBF5"
    grid_line = "rgba(215, 184, 146, 0.06)" if p["is_dark"] else "rgba(139, 108, 76, 0.07)"
    input_bg = "#2C1E15" if p["is_dark"] else "#FFFDF8"
    menu_bg = "#2A1C14" if p["is_dark"] else "#FCF8F2"
    st.markdown(
        f"""
        <style>
        :root {{
            --primary-color: {p["accent"]};
            --background-color: {p["sidebar_bg"]};
            --secondary-background-color: {p["subpanel_bg"]};
            --text-color: {p["ink"]};
        }}
        html, body, .stApp, [data-testid="stAppViewContainer"] {{
            background: {p["bg_grad"]};
            background-image:
                linear-gradient(to right, {grid_line} 1px, transparent 1px),
                linear-gradient(to bottom, {grid_line} 1px, transparent 1px),
                {p["bg_grad"]};
            background-size: 46px 46px, 46px 46px, cover;
            color: {p["ink"]} !important;
        }}
        [data-testid="stHeader"] {{
            background: transparent;
        }}
        [data-testid="stSidebar"] {{
            background: {p["sidebar_bg"]} !important;
            border-right: 1px solid {p["border"]};
            color: {p["ink"]} !important;
        }}
        [data-testid="stSidebar"] p,
        [data-testid="stSidebar"] span,
        [data-testid="stSidebar"] label,
        [data-testid="stSidebar"] div,
        [data-testid="stSidebar"] strong,
        [data-testid="stAppViewContainer"] p,
        [data-testid="stAppViewContainer"] li,
        [data-testid="stAppViewContainer"] label,
        [data-testid="stAppViewContainer"] [data-testid="stMarkdownContainer"],
        [data-testid="stAppViewContainer"] [data-testid="stMarkdownContainer"] *,
        [data-testid="stAppViewContainer"] [data-testid="stWidgetLabel"] *,
        [data-testid="stAppViewContainer"] .stRadio label span,
        [data-testid="stAppViewContainer"] .stCheckbox label span,
        [data-testid="stAppViewContainer"] [data-baseweb="tab"] *,
        [data-testid="stAppViewContainer"] [data-testid="stExpander"] summary *,
        [data-testid="stAppViewContainer"] [data-testid="stAlert"] p {{
            color: {p["ink"]} !important;
        }}
        [data-testid="stAppViewContainer"] h1,
        [data-testid="stAppViewContainer"] h2,
        [data-testid="stAppViewContainer"] h3,
        [data-testid="stAppViewContainer"] h4,
        [data-testid="stAppViewContainer"] h5,
        .inventra-header-card h1,
        .inventra-header-card h2,
        .inventra-kpi-val {{
            color: {p["heading"]} !important;
        }}
        [data-testid="stCaptionContainer"],
        [data-testid="stCaptionContainer"] *,
        [data-testid="stSidebar"] [data-testid="stCaptionContainer"] *,
        .inventra-kpi-label,
        .inventra-kpi-sub {{
            color: {p["ink_muted"]} !important;
        }}
        [data-baseweb="tab"][aria-selected="true"] *,
        .inventra-badge {{
            color: {p["accent"]} !important;
        }}
        .inventra-header-card {{
            background: {p["card_bg"]};
            border: 1px solid {p["border"]};
            border-radius: 18px;
            padding: 1.2rem 1.4rem;
            margin-bottom: 1rem;
            box-shadow: 0 10px 26px -12px rgba(45, 32, 22, 0.16);
        }}
        .inventra-badge {{
            display: inline-block;
            font-size: 0.72rem;
            font-weight: 700;
            letter-spacing: 0.06em;
            text-transform: uppercase;
            padding: 0.25rem 0.7rem;
            border-radius: 999px;
            background: {p["subpanel_bg"]} !important;
            border: 1px solid {p["border"]};
            color: {p["accent"]} !important;
            margin-bottom: 0.4rem;
        }}
        .inventra-kpi {{
            background: {p["card_bg"]};
            border: 1px solid {p["border"]};
            border-radius: 16px;
            padding: 0.95rem 1.1rem;
            box-shadow: 0 8px 22px -12px rgba(45, 32, 22, 0.14);
            height: 100%;
        }}
        .inventra-kpi-label {{
            font-size: 0.70rem;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.06em;
            margin-bottom: 0.25rem;
        }}
        .inventra-kpi-val {{
            font-size: 1.45rem;
            font-weight: 800;
            line-height: 1.2;
        }}
        .inventra-kpi-sub {{
            font-size: 0.74rem;
            margin-top: 0.25rem;
        }}
        div.stButton > button[kind="primary"],
        div[data-testid="stFormSubmitButton"] > button {{
            background: linear-gradient(135deg, {p["accent_soft"]} 0%, {p["accent"]} 100%) !important;
            color: {btn_text} !important;
            border: none !important;
            border-radius: 12px !important;
            font-weight: 600 !important;
        }}
        div.stButton > button[kind="primary"] *,
        div[data-testid="stFormSubmitButton"] > button * {{
            color: {btn_text} !important;
        }}
        div.stButton > button,
        [data-testid="stDownloadButton"] > button {{
            border-radius: 12px !important;
            border: 1px solid {p["border"]} !important;
            background: {p["card_bg"]} !important;
            color: {p["ink"]} !important;
        }}
        div.stButton > button *,
        [data-testid="stDownloadButton"] > button * {{
            color: {p["ink"]} !important;
        }}
        [data-testid="stExpander"],
        [data-testid="stForm"] {{
            background: {p["card_bg"]};
            border: 1px solid {p["border"]};
            border-radius: 14px;
        }}
        input, textarea, div[data-baseweb="input"], div[data-baseweb="select"] > div {{
            background-color: {input_bg} !important;
            color: {p["ink"]} !important;
            border-color: {p["border"]} !important;
        }}
        input::placeholder, textarea::placeholder {{
            color: {p["ink_muted"]} !important;
            opacity: 0.75 !important;
        }}
        div[data-baseweb="select"] span,
        div[data-baseweb="select"] div,
        [role="listbox"],
        [role="listbox"] li,
        [role="option"] {{
            color: {p["ink"]} !important;
        }}
        ul[role="listbox"], div[data-baseweb="popover"] > div {{
            background-color: {menu_bg} !important;
            border: 1px solid {p["border"]} !important;
        }}
        code, pre, [data-testid="stSidebar"] code, [data-testid="stMarkdownContainer"] code {{
            background-color: {p["subpanel_bg"]} !important;
            color: {p["ink"]} !important;
            border: 1px solid {p["border"]} !important;
            border-radius: 6px !important;
            padding: 0.12rem 0.38rem !important;
        }}
        </style>
        """,
        unsafe_allow_html=True,
    )


def render_page_header(title: str, subtitle: str, badge: str | None = None) -> None:
    badge_html = f'<div class="inventra-badge">{html.escape(badge)}</div>' if badge else ""
    st.markdown(
        f"""
        <div class="inventra-header-card">
            {badge_html}
            <h2 style="margin:0 0 0.25rem 0;font-weight:800;">{html.escape(title)}</h2>
            <p style="margin:0;opacity:0.86;font-size:0.88rem;">{html.escape(subtitle)}</p>
        </div>
        """,
        unsafe_allow_html=True,
    )


def render_kpi_row(items: list[tuple[str, str, str]]) -> None:
    cols = st.columns(len(items))
    for col, (label, val, sub) in zip(cols, items):
        with col:
            st.markdown(
                f"""
                <div class="inventra-kpi">
                    <div class="inventra-kpi-label">{html.escape(label)}</div>
                    <div class="inventra-kpi-val">{html.escape(val)}</div>
                    <div class="inventra-kpi-sub">{html.escape(sub)}</div>
                </div>
                """,
                unsafe_allow_html=True,
            )


def style_plotly(fig: go.Figure, palette_key: str, title: str | None = None, height: int = 340) -> go.Figure:
    p = PALETTES.get(palette_key, PALETTES["beige-cream"])
    fig.update_layout(
        title=dict(text=title, font=dict(color=p["heading"])) if title else None,
        height=height,
        paper_bgcolor="rgba(0,0,0,0)",
        plot_bgcolor="rgba(0,0,0,0)",
        font=dict(color=p["ink"], size=12),
        margin=dict(l=16, r=16, t=42 if title else 20, b=24),
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1, font=dict(color=p["ink"])),
        xaxis=dict(gridcolor=p["border"], zerolinecolor=p["border"], tickfont=dict(color=p["ink_muted"])),
        yaxis=dict(gridcolor=p["border"], zerolinecolor=p["border"], tickfont=dict(color=p["ink_muted"])),
    )
    return fig
