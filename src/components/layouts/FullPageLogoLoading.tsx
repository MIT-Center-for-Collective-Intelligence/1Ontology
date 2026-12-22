import { Box, Typography, keyframes } from "@mui/material";
import loaderAnimation from "../../../public/loader.gif";

// Taken from the logo artwork, so the glow and the progress line match it.
const AMBER = "#f0a030";
const STEEL_BLUE = "#4f8fb8";
/** The animation's own backdrop, shown in the tile until it has loaded. */
const ANIMATION_BACKDROP = "#e6d0bc";

const REDUCED_MOTION = "@media (prefers-reduced-motion: reduce)";

// Both animations only use transform and opacity, so they stay smooth while
// the main thread is busy loading the app.
const glow = keyframes`
  0%, 100% { opacity: 0.55; transform: scale(0.96); }
  50% { opacity: 1; transform: scale(1.04); }
`;

const slide = keyframes`
  from { transform: translateX(-100%); }
  to { transform: translateX(250%); }
`;

const FullPageLogoLoading = () => {
  const logoSrc =
    typeof loaderAnimation === "string"
      ? loaderAnimation
      : (loaderAnimation as any)?.src;
  return (
    <Box
      role="status"
      aria-label="Loading"
      sx={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "center",
        px: 3,
        overflow: "hidden",
        textAlign: "center",
        background:
          "radial-gradient(ellipse at 50% 42%, #17171b 0%, #0e0e10 45%, #09090a 100%)",
      }}
    >
      <Box sx={{ position: "relative" }}>
        {/* Soft light behind the tile: amber on the left, blue on the right, like the logo */}
        <Box
          aria-hidden
          sx={{
            position: "absolute",
            inset: "-150px",
            // closest-side ends each gradient at the box, so no edge shows.
            background: `radial-gradient(circle closest-side at 37% 50%, ${AMBER}38, ${AMBER}14 60%, transparent), radial-gradient(circle closest-side at 63% 50%, ${STEEL_BLUE}38, ${STEEL_BLUE}14 60%, transparent)`,
            animation: `${glow} 5s ease-in-out infinite`,
            [REDUCED_MOTION]: { animation: "none" },
          }}
        />
        <Box
          sx={{
            position: "relative",
            p: 1,
            borderRadius: "32px",
            background: "rgba(255, 255, 255, 0.05)",
            border: "1px solid rgba(255, 255, 255, 0.09)",
            boxShadow: "0 24px 60px rgba(0, 0, 0, 0.5)",
          }}
        >
          <Box
            component="img"
            src={logoSrc}
            alt=""
            width={220}
            height={220}
            sx={{
              display: "block",
              borderRadius: "24px",
              backgroundColor: ANIMATION_BACKDROP,
            }}
          />
        </Box>
      </Box>

      <Typography
        sx={{
          position: "relative",
          mt: 6,
          fontWeight: 700,
          fontSize: { xs: "23px", sm: "28px" },
          lineHeight: 1.25,
          letterSpacing: "-0.02em",
          color: "rgba(255, 255, 255, 0.95)",
        }}
      >
        The Ontology of Collective Intelligence
      </Typography>
      <Typography
        sx={{
          position: "relative",
          mt: 1.25,
          maxWidth: 520,
          fontSize: { xs: "0.95rem", sm: "1.05rem" },
          lineHeight: 1.55,
          color: "rgba(255, 255, 255, 0.62)",
        }}
      >
        Build, explore, and connect ideas with a calm, focused workspace.
      </Typography>

      <Box
        aria-hidden
        sx={{
          position: "relative",
          mt: 4,
          width: 140,
          height: 3,
          borderRadius: "999px",
          overflow: "hidden",
          background: "rgba(255, 255, 255, 0.1)",
        }}
      >
        <Box
          sx={{
            width: "40%",
            height: "100%",
            borderRadius: "999px",
            background: `linear-gradient(90deg, ${AMBER}, ${STEEL_BLUE})`,
            animation: `${slide} 1.6s cubic-bezier(0.45, 0, 0.55, 1) infinite`,
            [REDUCED_MOTION]: { animation: "none", mx: "auto" },
          }}
        />
      </Box>
    </Box>
  );
};

export default FullPageLogoLoading;
