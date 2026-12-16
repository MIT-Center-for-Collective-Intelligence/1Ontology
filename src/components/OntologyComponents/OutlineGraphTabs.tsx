import { Tab, Tabs } from "@mui/material";
import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import FormatListBulletedRoundedIcon from "@mui/icons-material/FormatListBulletedRounded";
import { a11yProps } from "@components/lib/utils/TabPanel";

/** Switches the sidebar between the outline and the graph: one pill-shaped
 * track, with the orange thumb (the Tabs indicator) sliding under the tab
 * that is open. */
const OutlineGraphTabs = ({
  value,
  onChange,
}: {
  value: number;
  onChange: (event: React.SyntheticEvent, value: number) => void;
}) => (
  <Tabs
    value={value}
    onChange={onChange}
    variant="fullWidth"
    aria-label="Outline or graph"
    sx={{
      mx: "10px",
      mt: "10px",
      mb: "10px",
      p: "3px",
      minHeight: 40,
      height: 40,
      borderRadius: "999px",
      backgroundColor: (theme) =>
        theme.palette.mode === "dark"
          ? "rgba(255, 255, 255, 0.07)"
          : "rgba(15, 23, 42, 0.08)",
      "& .MuiTabs-scroller": { height: "100%" },
      "& .MuiTabs-flexContainer, & .MuiTabs-list": { height: "100%" },
      "& .MuiTabs-indicator": {
        height: "100%",
        borderRadius: "999px",
        backgroundColor: "#ee7410",
        transition:
          "left 220ms cubic-bezier(0.2, 0, 0, 1), width 220ms cubic-bezier(0.2, 0, 0, 1)",
      },
      "@media (prefers-reduced-motion: reduce)": {
        "& .MuiTabs-indicator": { transition: "none" },
      },
      "& .MuiTab-root": {
        zIndex: 1,
        minHeight: 0,
        height: "100%",
        minWidth: 0,
        p: 0,
        gap: "7px",
        borderRadius: "999px",
        textTransform: "none",
        fontSize: "15px",
        fontWeight: 600,
        color: (theme) =>
          theme.palette.mode === "dark" ? "#a9b4c3" : "#475569",
        transition: "color 150ms ease",
        "& .MuiTab-icon, & .MuiTab-iconWrapper": { m: 0, fontSize: 18 },
        "&:hover": {
          color: (theme) =>
            theme.palette.mode === "dark" ? "#ffffff" : "#0f172a",
        },
        "&.Mui-selected": { color: "#ffffff" },
        "&.Mui-focusVisible": {
          outline: "2px solid",
          outlineColor: (theme) =>
            theme.palette.mode === "dark" ? "#90caf9" : "#1976d2",
          outlineOffset: "-2px",
        },
      },
    }}
  >
    <Tab
      label="Outline"
      icon={<FormatListBulletedRoundedIcon />}
      iconPosition="start"
      disableRipple
      {...a11yProps(0)}
    />
    <Tab
      label="Graph"
      icon={<AccountTreeOutlinedIcon />}
      iconPosition="start"
      disableRipple
      {...a11yProps(1)}
    />
  </Tabs>
);

export default OutlineGraphTabs;
