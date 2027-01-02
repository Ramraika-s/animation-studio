import type { ReactNode } from "react";
import { interpolate, spring } from "remotion";
import { quantizeAnimFrame } from "../engine/motion.js";
import type {
  ChecklistStrikeGagSpec,
  FakeChatGagSpec,
  HistoryGagOverlay,
  PropPopupGagSpec,
  VersusClashGagSpec,
} from "./schema.js";
import { HISTORY_PALETTE, getHistorySafeInsets } from "./theme.js";

interface CommonGagProps {
  width: number;
  height: number;
  localMs: number;
  frame: number;
  fps: number;
  isVertical: boolean;
  displayFont: string;
  bodyFont: string;
}

function renderMiniAvatarBadge(label: string, color: string, ink: string, isVertical: boolean): ReactNode {
  const initial = (label.trim()[0] ?? "?").toUpperCase();
  const sz = isVertical ? 58 : 62;
  return (
    <div
      style={{
        width: sz,
        height: sz,
        borderRadius: "50%",
        backgroundColor: color,
        border: `3.5px solid ${ink}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        color: HISTORY_PALETTE.parchmentIvory,
        fontWeight: 900,
        fontSize: isVertical ? 26 : 28,
      }}
    >
      {initial}
    </div>
  );
}

/**
 * Doc #1 Modern Gag Template 1 — `FakeChatGag`
 * Historical empires/leaders arguing in a sepia-inked focused phone/group-chat UI.
 */
export function FakeChatGag(props: CommonGagProps & { spec: FakeChatGagSpec }): ReactNode {
  const { spec, width, height, localMs, frame, fps, isVertical, displayFont, bodyFont } = props;
  const insets = getHistorySafeInsets(width, height, isVertical);
  const animF = quantizeAnimFrame(frame, fps, 12);
  const typingDot = Math.floor(animF / Math.max(1, Math.round(fps / 12))) % 3;
  const ink = HISTORY_PALETTE.sepiaInk;
  const cardWidth = isVertical ? undefined : Math.min(880, width - insets.left - insets.right - 220);

  return (
    <div
      data-component="fake-chat-gag"
      data-card-layout={isVertical ? "mobile_vertical" : "desktop_focused"}
      style={{
        position: "absolute",
        top: insets.top + (isVertical ? 84 : 74),
        ...(isVertical
          ? { left: insets.left + 8, right: insets.right + 8 }
          : { left: "50%", width: cardWidth, transform: "translateX(-50%)" }),
        zIndex: 28,
        backgroundColor: HISTORY_PALETTE.parchmentIvory,
        border: `6px solid ${ink}`,
        borderRadius: 22,
        boxShadow: `12px 12px 0 ${ink}`,
        overflow: "hidden",
        fontFamily: bodyFont,
      }}
    >
      {/* Header bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 14,
          padding: isVertical ? "18px 20px" : "20px 28px",
          backgroundColor: HISTORY_PALETTE.maritimeSlate,
          borderBottom: `5px solid ${HISTORY_PALETTE.brassGold}`,
          color: HISTORY_PALETTE.agedParchment,
        }}
      >
        <div
          style={{
            fontFamily: displayFont,
            fontSize: isVertical ? 34 : 38,
            fontWeight: 900,
            letterSpacing: 1.2,
            lineHeight: 1.1,
          }}
        >
          # {spec.channel_name}
        </div>
        <div
          style={{
            padding: isVertical ? "6px 14px" : "7px 18px",
            backgroundColor: HISTORY_PALETTE.brassGold,
            color: ink,
            fontSize: isVertical ? 18 : 20,
            fontWeight: 900,
            borderRadius: 999,
            border: `2.5px solid ${ink}`,
            letterSpacing: 1,
            flexShrink: 0,
          }}
        >
          {spec.platform_badge ?? "DIPLOMAT CHAT"}
        </div>
      </div>

      {/* Message list */}
      <div
        style={{
          padding: isVertical ? "24px 20px" : "28px 32px",
          display: "flex",
          flexDirection: "column",
          gap: isVertical ? 20 : 24,
        }}
      >
        {spec.messages.map((msg, idx) => {
          const visible = localMs >= msg.appear_at_ms;
          if (!visible) return null;
          const isRight = msg.side === "right";
          const bg = isRight ? HISTORY_PALETTE.maritimeSlate : "#EADBC0";
          const fg = isRight ? HISTORY_PALETTE.agedParchment : ink;
          return (
            <div
              key={`msg-${idx}`}
              style={{
                display: "flex",
                flexDirection: isRight ? "row-reverse" : "row",
                alignItems: "flex-start",
                gap: 14,
              }}
            >
              {renderMiniAvatarBadge(
                msg.sender,
                msg.avatar_color ?? (isRight ? HISTORY_PALETTE.crimsonAlert : "#4A5C59"),
                ink,
                isVertical,
              )}
              <div
                style={{
                  maxWidth: "82%",
                  backgroundColor: bg,
                  color: fg,
                  border: `3.5px solid ${ink}`,
                  borderRadius: 16,
                  padding: isVertical ? "14px 20px" : "18px 24px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 10,
                    alignItems: "baseline",
                    marginBottom: 8,
                  }}
                >
                  <span
                    style={{
                      fontWeight: 900,
                      fontSize: isVertical ? 23 : 25,
                      color: isRight ? HISTORY_PALETTE.brassGold : HISTORY_PALETTE.crimsonDark,
                    }}
                  >
                    {msg.sender}
                  </span>
                  {msg.role ? (
                    <span
                      style={{
                        fontSize: isVertical ? 18 : 19,
                        color: isRight ? "#D7CEB8" : "#4B3E31",
                        fontWeight: 700,
                      }}
                    >
                      {msg.role}
                    </span>
                  ) : null}
                  {msg.timestamp ? (
                    <span
                      style={{
                        fontSize: isVertical ? 17 : 18,
                        color: isRight ? "#C4BAA5" : "#4B3E31",
                        marginLeft: "auto",
                        fontWeight: 700,
                      }}
                    >
                      {msg.timestamp}
                    </span>
                  ) : null}
                </div>
                <div
                  style={{
                    fontSize: isVertical ? 32 : 34,
                    lineHeight: 1.28,
                    fontWeight: 700,
                    wordBreak: "break-word",
                  }}
                >
                  {msg.text}
                </div>
              </div>
            </div>
          );
        })}

        {spec.typing_sender ? (
          <div
            style={{
              fontSize: isVertical ? 22 : 24,
              fontWeight: 800,
              color: "#4B3E31",
              paddingLeft: isVertical ? 72 : 76,
            }}
          >
            {spec.typing_sender} is typing{[" .", " ..", " ..."][typingDot]}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Doc #1 Modern Gag Template 2 — `VersusClashGag`
 * `ROUND 1` fighting-game clash screen with animated HP bars and sepia-ink diagonal split.
 */
export function VersusClashGag(props: CommonGagProps & { spec: VersusClashGagSpec }): ReactNode {
  const { spec, width, height, localMs, isVertical, displayFont, bodyFont } = props;
  const insets = getHistorySafeInsets(width, height, isVertical);
  const ink = HISTORY_PALETTE.sepiaInk;
  const fillP = Math.min(1, Math.max(0.2, localMs / 650));
  const leftAccent = spec.left.accent_color ?? HISTORY_PALETTE.crimsonAlert;
  const rightAccent = spec.right.accent_color ?? HISTORY_PALETTE.brassGold;

  const renderFighterCard = (
    fighter: VersusClashGagSpec["left"],
    accent: string,
    alignRight: boolean,
  ) => {
    const shownHp = Math.max(0, Math.min(100, fighter.hp_percent * fillP));
    return (
      <div
        style={{
          flex: 1,
          backgroundColor: HISTORY_PALETTE.parchmentIvory,
          border: `5px solid ${ink}`,
          boxShadow: `8px 8px 0 ${ink}`,
          padding: isVertical ? "16px 18px" : "20px 26px",
          display: "flex",
          flexDirection: "column",
          gap: 10,
          textAlign: alignRight && !isVertical ? "right" : "left",
        }}
      >
        <div
          style={{
            fontFamily: displayFont,
            fontSize: isVertical ? 28 : 34,
            fontWeight: 900,
            color: ink,
            letterSpacing: 1.2,
          }}
        >
          {fighter.name}
        </div>
        {fighter.subtitle ? (
          <div style={{ fontFamily: bodyFont, fontSize: 18, fontWeight: 700, color: HISTORY_PALETTE.sepiaSoft }}>
            {fighter.subtitle}
          </div>
        ) : null}
        {/* HP bar */}
        <div
          style={{
            height: 28,
            width: "100%",
            backgroundColor: HISTORY_PALETTE.maritimeSlate,
            border: `3.5px solid ${ink}`,
            overflow: "hidden",
            position: "relative",
          }}
        >
          <div
            style={{
              height: "100%",
              width: `${shownHp.toFixed(1)}%`,
              backgroundColor: accent,
              float: alignRight && !isVertical ? "right" : "left",
            }}
          />
        </div>
        <div style={{ fontFamily: bodyFont, fontSize: 16, fontWeight: 900, color: HISTORY_PALETTE.crimsonDark }}>
          MORALE: {Math.round(fighter.hp_percent)}%
        </div>
      </div>
    );
  };

  return (
    <div
      data-component="versus-clash-gag"
      style={{
        position: "absolute",
        top: insets.top + (isVertical ? 140 : 120),
        left: insets.left,
        right: insets.right,
        zIndex: 28,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 20,
      }}
    >
      <div
        style={{
          padding: "8px 26px",
          backgroundColor: HISTORY_PALETTE.maritimeSlate,
          border: `4px solid ${HISTORY_PALETTE.brassGold}`,
          color: HISTORY_PALETTE.brassGold,
          fontFamily: displayFont,
          fontSize: isVertical ? 28 : 32,
          fontWeight: 900,
          letterSpacing: 2.5,
          boxShadow: `6px 6px 0 ${ink}`,
        }}
      >
        {spec.round_label ?? "ROUND 1"}
      </div>

      <div
        style={{
          width: "100%",
          display: "flex",
          flexDirection: isVertical ? "column" : "row",
          alignItems: "stretch",
          gap: isVertical ? 16 : 24,
        }}
      >
        {renderFighterCard(spec.left, leftAccent, false)}

        <div
          style={{
            alignSelf: "center",
            width: isVertical ? 76 : 92,
            height: isVertical ? 76 : 92,
            borderRadius: "50%",
            backgroundColor: HISTORY_PALETTE.crimsonAlert,
            border: `5px solid ${ink}`,
            boxShadow: `6px 6px 0 ${ink}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: HISTORY_PALETTE.parchmentIvory,
            fontFamily: displayFont,
            fontSize: isVertical ? 30 : 36,
            fontWeight: 900,
            flexShrink: 0,
            transform: "rotate(-6deg)",
          }}
        >
          {spec.vs_label ?? "VS"}
        </div>

        {renderFighterCard(spec.right, rightAccent, true)}
      </div>
    </div>
  );
}

/**
 * Doc #1 Modern Gag Template 3 — `ChecklistStrikeGag`
 * Archival parchment clipboard crossing items off with red ink and slamming a rubber stamp.
 */
export function ChecklistStrikeGag(props: CommonGagProps & { spec: ChecklistStrikeGagSpec }): ReactNode {
  const { spec, width, height, localMs, frame, fps, isVertical, displayFont, bodyFont } = props;
  const insets = getHistorySafeInsets(width, height, isVertical);
  const ink = HISTORY_PALETTE.sepiaInk;
  const stampVisible = Boolean(spec.stamp_text && localMs >= (spec.stamp_at_ms ?? 0));
  const stampLocalFrame = Math.max(0, frame - Math.round(((spec.stamp_at_ms ?? 0) / 1000) * fps));
  const stampScale = stampVisible
    ? interpolate(
        spring({ frame: stampLocalFrame, fps, config: { damping: 12, stiffness: 220, mass: 0.7 } }),
        [0, 1],
        [1.35, 1.0],
      )
    : 1;

  return (
    <div
      data-component="checklist-strike-gag"
      style={{
        position: "absolute",
        top: insets.top + (isVertical ? 16 : 36),
        right: isVertical ? insets.right + 32 : insets.right + 48,
        left: isVertical ? insets.left + 20 : undefined,
        width: isVertical ? undefined : 620,
        zIndex: 26,
        backgroundColor: HISTORY_PALETTE.parchmentIvory,
        border: `5px solid ${ink}`,
        borderRadius: 12,
        boxShadow: `12px 12px 0 ${ink}`,
        padding: isVertical ? "24px 22px 18px" : "34px 32px 28px",
        fontFamily: bodyFont,
      }}
    >
      {/* Brass clipboard clip */}
      <div
        style={{
          position: "absolute",
          top: -18,
          left: "50%",
          transform: "translateX(-50%)",
          width: 128,
          height: 30,
          backgroundColor: HISTORY_PALETTE.brassGold,
          border: `4px solid ${ink}`,
          borderRadius: 6,
        }}
      />

      <div
        style={{
          fontFamily: displayFont,
          fontSize: isVertical ? 28 : 30,
          fontWeight: 900,
          color: ink,
          letterSpacing: 1.4,
          borderBottom: `3.5px solid ${ink}`,
          paddingBottom: 10,
          marginBottom: 14,
        }}
      >
        {spec.title}
      </div>
      {spec.subtitle ? (
        <div style={{ fontSize: 16, fontWeight: 700, color: HISTORY_PALETTE.sepiaSoft, marginBottom: 12 }}>
          {spec.subtitle}
        </div>
      ) : null}

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {spec.items.map((item, idx) => {
          const isStruck =
            item.status === "crossed" &&
            (item.strike_at_ms === undefined || localMs >= item.strike_at_ms);
          const isChecked = item.status === "checked";
          return (
            <div key={`chk-${idx}`} style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <div
                style={{
                  width: 30,
                  height: 30,
                  flexShrink: 0,
                  border: `3.5px solid ${ink}`,
                  backgroundColor: isStruck
                    ? HISTORY_PALETTE.crimsonAlert
                    : isChecked
                      ? HISTORY_PALETTE.maritimeSlate
                      : HISTORY_PALETTE.agedParchment,
                  color: HISTORY_PALETTE.parchmentIvory,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 900,
                  fontSize: 18,
                }}
              >
                {isStruck ? "X" : isChecked ? "✓" : ""}
              </div>
              <div style={{ position: "relative", fontSize: isVertical ? 22 : 24, fontWeight: 700, color: ink }}>
                {item.text}
                {isStruck ? (
                  <div
                    style={{
                      position: "absolute",
                      left: -4,
                      right: -4,
                      top: "50%",
                      height: 4.5,
                      backgroundColor: HISTORY_PALETTE.crimsonAlert,
                      transform: "translateY(-50%) rotate(-1.5deg)",
                    }}
                  />
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {stampVisible && spec.stamp_text ? (
        <div
          style={{
            marginTop: 18,
            display: "inline-block",
            padding: "8px 22px",
            border: `5px solid ${spec.stamp_color ?? HISTORY_PALETTE.crimsonAlert}`,
            color: spec.stamp_color ?? HISTORY_PALETTE.crimsonAlert,
            backgroundColor: HISTORY_PALETTE.parchmentIvory,
            fontFamily: displayFont,
            fontSize: isVertical ? 28 : 30,
            fontWeight: 900,
            letterSpacing: 2.2,
            transform: `rotate(-5deg) scale(${stampScale.toFixed(3)})`,
            transformOrigin: "left center",
          }}
        >
          {spec.stamp_text}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Doc #1 Modern Gag Template 4 — `PropPopupGag`
 * Inked character hand sliding in from frame edge holding a physical newspaper, telegram, treaty, or receipt.
 */
export function PropPopupGag(props: CommonGagProps & { spec: PropPopupGagSpec }): ReactNode {
  const { spec, width, height, frame, fps, isVertical, displayFont, bodyFont } = props;
  const insets = getHistorySafeInsets(width, height, isVertical);
  const ink = HISTORY_PALETTE.sepiaInk;
  const enter = spring({ frame, fps, config: { damping: 14, stiffness: 160, mass: 0.7 } });
  const slidePx = Math.round((1 - Math.max(0.25, enter)) * 80);

  const posStyle: Record<string, string | number> =
    spec.side === "left"
      ? { left: insets.left, bottom: insets.bottom + 36, transform: `translateX(-${slidePx}px) rotate(-3deg)` }
      : spec.side === "right"
        ? { right: insets.right, bottom: insets.bottom + 36, transform: `translateX(${slidePx}px) rotate(3deg)` }
        : { left: "50%", bottom: insets.bottom + 24, transform: `translate(-50%, ${slidePx}px)` };

  const kindLabel: Record<PropPopupGagSpec["prop_kind"], string> = {
    newspaper: "THE DAILY DISPATCH",
    telegram: "URGENT TELEGRAM",
    treaty: "OFFICIAL TREATY",
    map_scroll: "FIELD MAP",
    receipt: "ROYAL RECEIPT",
  };

  return (
    <div
      data-component="prop-popup-gag"
      data-prop-kind={spec.prop_kind}
      style={{
        position: "absolute",
        ...posStyle,
        width: isVertical ? Math.min(insets.innerWidth - 20, 620) : 520,
        zIndex: 27,
        backgroundColor: HISTORY_PALETTE.agedParchment,
        border: `5px solid ${ink}`,
        boxShadow: `10px 10px 0 ${ink}`,
        padding: "20px 26px",
        fontFamily: bodyFont,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          borderBottom: `3px solid ${ink}`,
          paddingBottom: 6,
          marginBottom: 10,
          fontSize: 14,
          fontWeight: 900,
          letterSpacing: 1.5,
          color: HISTORY_PALETTE.maritimeSlate,
        }}
      >
        <span>{kindLabel[spec.prop_kind]}</span>
        {spec.date_tag ? <span>{spec.date_tag}</span> : null}
      </div>

      <div
        style={{
          fontFamily: displayFont,
          fontSize: isVertical ? 30 : 34,
          fontWeight: 900,
          lineHeight: 1.12,
          color: ink,
        }}
      >
        {spec.headline}
      </div>
      {spec.subtext ? (
        <div style={{ fontSize: 20, fontWeight: 600, color: HISTORY_PALETTE.sepiaSoft, marginTop: 8 }}>
          {spec.subtext}
        </div>
      ) : null}

      {spec.stamp_text ? (
        <div
          style={{
            marginTop: 12,
            display: "inline-block",
            padding: "4px 14px",
            border: `3.5px solid ${HISTORY_PALETTE.crimsonAlert}`,
            color: HISTORY_PALETTE.crimsonAlert,
            fontFamily: displayFont,
            fontWeight: 900,
            fontSize: 18,
            letterSpacing: 1.8,
            transform: "rotate(-4deg)",
          }}
        >
          {spec.stamp_text}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Dispatcher for all 4 Doc #1 Modern Gag Cutaway Templates.
 */
export function HistoryGagRenderer(props: CommonGagProps & { gag: HistoryGagOverlay }): ReactNode {
  switch (props.gag.kind) {
    case "fake_chat":
      return <FakeChatGag {...props} spec={props.gag} />;
    case "versus_clash":
      return <VersusClashGag {...props} spec={props.gag} />;
    case "checklist_strike":
      return <ChecklistStrikeGag {...props} spec={props.gag} />;
    case "prop_popup":
      return <PropPopupGag {...props} spec={props.gag} />;
  }
}
