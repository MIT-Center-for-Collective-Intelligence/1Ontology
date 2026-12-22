import HistoryIcon from "@mui/icons-material/History";
import {
  Alert,
  Box,
  GlobalStyles,
  IconButton,
  InputAdornment,
  Link,
  List,
  ListItem,
  Skeleton,
  TextField,
  Tooltip,
  Typography,
  useTheme,
} from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";
import CloseIcon from "@mui/icons-material/Close";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { SCROLL_BAR_STYLE } from "@components/lib/CONSTANTS";
import {
  getBrowser,
  getOperatingSystem,
} from "@components/lib/firestoreClient/errors.firestore";
import { Post } from "@components/lib/utils/Post";

/** Where the listed results are from: the nodes this page has loaded, matched
 * as the user types, or a search of the whole ontology. The local matches also
 * stand in for a search that failed or found nothing. */
type ResultsSource = "quick" | "search" | "failed" | "empty";

/** Whether each word typed is in the node's title. Fuse alone also matches on
 * a few shared letters ("Act" for "Teach"). */
const hasEveryWord = (node: any, query: string) => {
  const title = `${node.title ?? ""} ${node.context?.title ?? ""}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => title.includes(word));
};

const SearchSideBar = ({
  openSearchedNode,
  searchWithFuse,
  lastSearches,
  updateLastSearches,
  appName,
  isExperimentalSearch,
  onSearchChange,
  onFocusChange,
  publicMode = false,
}: {
  openSearchedNode: any;
  searchWithFuse: any;
  lastSearches: any[];
  updateLastSearches: Function;
  appName: string;
  isExperimentalSearch: boolean;
  onSearchChange?: (value: string) => void;
  onFocusChange?: (focused: boolean) => void;
  // Public-link visitors search through the token-gated public endpoint.
  publicMode?: boolean;
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [isListOpen, setIsListOpen] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [searchResults, setSearchResults] = useState<any>([]);
  const [loadingSearchResult, setLoadingSearchResult] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectOnMouseUpRef = useRef(false);
  const pendingSelectRef = useRef(false);
  const [searchRefreshKey, setSearchRefreshKey] = useState(0);
  const [errorSearch, setErrorSearch] = useState(false);
  const [resultsSource, setResultsSource] = useState<ResultsSource>("quick");
  // The latest search: an answer that arrives after the user has typed again
  // is dropped.
  const searchIdRef = useRef(0);

  const theme = useTheme();

  const getSearchResults = (query: string) => {
    return (searchWithFuse?.(query) ?? [])
      .filter((node: any) => hasEveryWord(node, query))
      .slice(0, 30);
  };

  const dropSearch = () => {
    searchIdRef.current += 1;
    setLoadingSearchResult(false);
    setErrorSearch(false);
    setResultsSource("quick");
  };

  const handleFocus = (
    event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    event.currentTarget.select();
    selectOnMouseUpRef.current = true;
    pendingSelectRef.current = true;
    setIsFocused(true);
    if (onFocusChange) onFocusChange(true);

    if (searchQuery.trim() !== "") {
      // Keep Chroma results visible; do not close the panel on refocus.
      if (searchResults.length > 0) {
        setIsListOpen(true);
      } else {
        setSearchResults(getSearchResults(searchQuery.trim()));
        if (resultsSource === "search") setResultsSource("quick");
        setSearchRefreshKey((prevKey) => prevKey + 1);
        setIsListOpen(true);
      }
    } else if (lastSearches.length > 0) {
      setIsListOpen(true);
    }

    updateLastSearches();
  };

  const handleMouseDown = () => {
    if (document.activeElement === inputRef.current) {
      selectOnMouseUpRef.current = false;
    }
  };
  const clearSearch = () => {
    dropSearch();
    setSearchResults([]);
    setSearchQuery("");
    setIsListOpen(false);
    setIsFocused(false);
    if (onFocusChange) onFocusChange(false);
    if (onSearchChange) onSearchChange("");
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    dropSearch();
    setSearchQuery(value);
    if (onSearchChange) onSearchChange(value);
    if (value.trim()) {
      setSearchResults(getSearchResults(value.trim()));
      setIsListOpen(true);
      setIsFocused(true);
      if (onFocusChange) onFocusChange(true);
    } else {
      setSearchResults([]);
      setIsListOpen(!!lastSearches.length);
      setIsFocused(false);
      if (onFocusChange) onFocusChange(false);
    }
  };

  const handleNodeClick = (node: any) => {
    openSearchedNode(node);
    setSearchQuery(node.title);
    if (onSearchChange) onSearchChange("");
    updateLastSearches(node);
    setIsListOpen(false);
    setIsFocused(false);
    if (onFocusChange) onFocusChange(false);
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        sidebarRef.current &&
        !sidebarRef.current.contains(event.target as Node)
      ) {
        setIsFocused(false);
        setIsListOpen(false);
        if (onFocusChange) onFocusChange(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [onFocusChange]);

  useEffect(() => {
    if (!isFocused || !inputRef.current) {
      return;
    }

    if (document.activeElement !== inputRef.current) {
      inputRef.current.focus({ preventScroll: true });
    }

    if (pendingSelectRef.current) {
      inputRef.current.select();
      pendingSelectRef.current = false;
    }
    // Intentionally omit loadingSearchResult: when a search finishes the input
    // may be refocused, and that used to re-enter handleFocus and close the list.
  }, [isFocused, searchQuery, isListOpen]);

  const searchQueryHandler = useCallback(async () => {
    if (!searchQuery.trim()) return;
    searchIdRef.current += 1;
    const searchId = searchIdRef.current;

    try {
      setErrorSearch(false);
      setLoadingSearchResult(true);
      setIsListOpen(true);
      setIsFocused(true);
      if (onFocusChange) onFocusChange(true);

      const fuseSearch = searchWithFuse?.(searchQuery) ?? [];
      const response: any = await Post(publicMode ? "/public/search" : "/searchChroma", {
        query: searchQuery,
        appName: appName || null,
        resultsNum: 100,
        ...(publicMode
          ? {
              browser: getBrowser(),
              operatingSystem: getOperatingSystem(),
            }
          : {}),
      });
      if (searchIdRef.current !== searchId) return;
      const chromaResults: any[] = [...(response.results || [])];
      const results =
        chromaResults.length > 0
          ? chromaResults
          : fuseSearch.slice(0, 30);

      setSearchResults(results);
      setResultsSource(chromaResults.length > 0 ? "search" : "empty");
      setIsListOpen(true);
    } catch (error) {
      console.error(error);
      if (searchIdRef.current !== searchId) return;
      setErrorSearch(true);
      const fuseFallback = searchWithFuse?.(searchQuery)?.slice(0, 30) ?? [];
      if (fuseFallback.length > 0) {
        setSearchResults(fuseFallback);
        setResultsSource("failed");
        setErrorSearch(false);
        setIsListOpen(true);
      }
    } finally {
      if (searchIdRef.current === searchId) setLoadingSearchResult(false);
    }
  }, [searchQuery, searchWithFuse, appName, onFocusChange, publicMode]);

  const onKeyDown = (event: any) => {
    if (event.key === "Enter") {
      searchQueryHandler();
    }
    if (event.key === "Escape") {
      dropSearch();
      setSearchResults([]);
      setSearchQuery("");
      if (onSearchChange) onSearchChange("");
    }
  };

  const renderListItem = (node: any, lastSearch: boolean = false) => (
    <ListItem
      key={node.id}
      onClick={() => handleNodeClick(node)}
      sx={{
        display: "flex",
        alignItems: "center",
        color: (theme) => theme.palette.text.primary,
        cursor: "pointer",
        borderRadius: "12px",
        px: 1.25,
        py: 1,
        my: 0.25,
        gap: 1,
        whiteSpace: "normal",
        transition: "background-color 0.15s ease",
        "&:hover": {
          backgroundColor: (theme) =>
            theme.palette.mode === "dark"
              ? "rgba(255, 255, 255, 0.08)"
              : "rgba(15, 23, 42, 0.06)",
        },
      }}
    >
      {lastSearch ? (
        <HistoryIcon
          sx={{
            fontSize: 18,
            color: (theme) => theme.palette.text.secondary,
          }}
        />
      ) : (
        <SearchIcon
          sx={{
            fontSize: 18,
            color: (theme) => theme.palette.text.secondary,
          }}
        />
      )}
      <Typography sx={{ fontSize: "0.95rem", lineHeight: 1.35 }}>
        {node.title}
        {!!node.context?.title && ` at ${node.context.title}`}
      </Typography>
    </ListItem>
  );

  const resultsPanelSx = {
    position: "absolute",
    top: "calc(100% + 6px)",
    left: "10px",
    right: "10px",
    zIndex: (theme: any) => theme.zIndex.modal + 1,
    // Tall panel: use most of the viewport so many results are visible (inner list scrolls)
    height: "calc(100vh - 118px)",
    maxHeight: "calc(100vh - 118px)",
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
    py: "8px",
    borderRadius: "18px",
    border: "1px solid",
    borderColor: (theme: any) =>
      theme.palette.mode === "dark"
        ? "rgba(255, 255, 255, 0.12)"
        : "rgba(15, 23, 42, 0.10)",
    backgroundColor: (theme: any) =>
      theme.palette.mode === "dark"
        ? "rgba(20, 20, 20, 0.98)"
        : "rgba(255, 255, 255, 1)",
    boxShadow: (theme: any) =>
      theme.palette.mode === "dark"
        ? "0 18px 44px rgba(0, 0, 0, 0.55)"
        : "0 18px 44px rgba(15, 23, 42, 0.16)",
    backdropFilter: "blur(10px)",
  };

  const headingSx = {
    fontSize: "0.8rem",
    fontWeight: 600,
    color: "text.secondary",
  } as const;

  const resultsHeading = (
    <Box sx={{ px: 2, pb: 0.75, flexShrink: 0 }}>
      {resultsSource === "search" ? (
        <Typography sx={headingSx}>Search results</Typography>
      ) : resultsSource === "quick" ? (
        <>
          <Typography sx={headingSx}>
            {searchResults.length > 0
              ? "Quick matches from the nodes loaded so far"
              : "No quick matches in the nodes loaded so far"}
          </Typography>
          <Link
            component="button"
            type="button"
            underline="hover"
            onClick={searchQueryHandler}
            sx={{ fontSize: "0.8rem", fontWeight: 600, textAlign: "left" }}
          >
            Press Enter to search the whole ontology
          </Link>
        </>
      ) : (
        <Alert severity="warning" sx={{ borderRadius: "12px", py: 0 }}>
          {resultsSource === "failed"
            ? "The search isn't working right now. These are only quick matches from the nodes loaded so far."
            : searchResults.length > 0
              ? "The search found nothing. These are only quick matches from the nodes loaded so far."
              : "The search found nothing."}
        </Alert>
      )}
    </Box>
  );

  return (
    <Box
      ref={sidebarRef}
      sx={{
        position: "relative",
        overflow: "visible",
        maxHeight: "fit-content",
        borderRadius: "32px",
        /*         border: isFocused ? "1px solid gray" : "", */
        mt: "8px",
        zIndex: isListOpen || loadingSearchResult ? 1400 : 2,
      }}
    >
      <GlobalStyles
        styles={{
          "& input:-webkit-autofill": {
            boxShadow: `0px 0px 0px 100px ${
              theme.palette.mode === "dark" ? "black" : "white"
            } inset !important`,
            WebkitTextFillColor: `${
              theme.palette.mode === "dark" ? "#fff" : "#000"
            } !important`,
            caretColor: "#fff !important",
            borderRadius: "0 !important",
          },
        }}
      />

      <TextField
        inputRef={inputRef}
        placeholder="Search..."
        value={searchQuery}
        onChange={handleInputChange}
        onFocus={handleFocus}
/*         onMouseDown={handleMouseDown} */
        onKeyDown={onKeyDown}
        fullWidth
        slotProps={{
          input: {
            sx: {
              border: "1px solid",
              borderColor: (theme) =>
                theme.palette.mode === "dark"
                  ? "rgba(255, 255, 255, 0.22)"
                  : "rgba(15, 23, 42, 0.16)",
              // 16px on phones: iOS zooms the page into anything smaller
              fontSize: { xs: "16px", md: "15px" },
              borderRadius: "999px",
              backgroundColor: (theme) =>
                theme.palette.mode === "dark"
                  ? "rgba(5, 5, 5, 0.86)"
                  : "rgba(255, 255, 255, 0.92)",
              padding: "0 12px",
              height: "40px",
              transition:
                "background-color 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease",
              backdropFilter: "blur(12px)",
              "&:hover": {
                backgroundColor: (theme) =>
                  theme.palette.mode === "dark"
                    ? "rgba(12, 12, 12, 0.95)"
                    : "rgba(255, 255, 255, 1)",
                borderColor: (theme) =>
                  theme.palette.mode === "dark"
                    ? "rgba(255, 255, 255, 0.34)"
                    : "rgba(15, 23, 42, 0.24)",
              },
              "&.Mui-focused": {
                backgroundColor: (theme) =>
                  theme.palette.mode === "dark"
                    ? "rgba(5, 5, 5, 0.98)"
                    : "rgba(255, 255, 255, 1)",
                boxShadow: (theme) =>
                  theme.palette.mode === "dark"
                    ? `0 0 0 2px ${theme.palette.primary.dark}, 0 10px 30px rgba(0,0,0,0.45)`
                    : `0 0 0 2px ${theme.palette.primary.light}, 0 10px 30px rgba(15,23,42,0.12)`,
                borderColor: (theme) => theme.palette.primary.main,
              },
              "& .MuiOutlinedInput-notchedOutline": {
                border: "none",
              },
              "& input": {
                padding: "0",
                color: (theme) => theme.palette.text.primary,
                fontWeight: 500,
                "&::placeholder": {
                  color: (theme) => theme.palette.text.disabled,
                  opacity: 0.8,
                },
              },
            },
            startAdornment: (
              <InputAdornment position="start" sx={{ mr: 0, ml: 0 }}>
                <IconButton
                  sx={{
                    mr: "8px",
                    p: 0,
                    cursor: "default",
                    color: (theme) =>
                      theme.palette.mode === "dark"
                        ? "rgba(255,255,255,0.4)"
                        : "rgba(0,0,0,0.4)",
                  }}
                  disableRipple
                  tabIndex={-1}
                >
                  <SearchIcon sx={{ fontSize: 20 }} />
                </IconButton>
              </InputAdornment>
            ),
            /* Always mount end adornment so MUI doesn't tear down the <input> when focus
             * or `searchValue` toggles visibility of these controls (that remount drops focus). */
            endAdornment: (
              <InputAdornment
                position="end"
                sx={{ marginRight: 0, maxHeight: "none" }}
              >
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    width: searchQuery.trim() ? "auto" : 0,
                    minWidth: 0,
                    overflow: "hidden",
                  }}
                >
                  <Tooltip title="Search">
                    <span>
                      <IconButton
                        size="small"
                        onClick={searchQueryHandler}
                        disabled={!searchQuery.trim()}
                        sx={{
                          backgroundColor: (theme) =>
                            theme.palette.primary.main,
                          color: "white",
                          width: 28,
                          height: 28,
                          flexShrink: 0,
                          "&:hover": {
                            backgroundColor: (theme) =>
                              theme.palette.primary.dark,
                          },
                        }}
                      >
                        <SearchIcon sx={{ fontSize: 18 }} />
                      </IconButton>
                    </span>
                  </Tooltip>
                  <Tooltip title="Clear">
                    <span>
                      <IconButton
                        size="small"
                        onClick={clearSearch}
                        disabled={!searchQuery.trim()}
                        sx={{
                          color: (theme) => theme.palette.text.secondary,
                          width: 28,
                          height: 28,
                          flexShrink: 0,
                          "&:hover": {
                            color: (theme) => theme.palette.error.main,
                            backgroundColor: (theme) =>
                              theme.palette.mode === "dark"
                                ? "rgba(255,0,0,0.15)"
                                : "rgba(255,0,0,0.08)",
                          },
                        }}
                      >
                        <CloseIcon sx={{ fontSize: 18 }} />
                      </IconButton>
                    </span>
                  </Tooltip>
                </Box>
              </InputAdornment>
            ),
          },
        }}
        sx={{
          px: "10px",
          position: "relative",
          zIndex: (theme) => theme.zIndex.modal + 2,
          borderBottom: "none",
          transition: "background-color 0.3s ease, border-bottom 0.3s ease",
        }}
      />

      {loadingSearchResult && isFocused && (
        <Box sx={resultsPanelSx}>
          <List
            sx={{
              py: 0,
              px: 1,
              flex: 1,
              minHeight: 0,
              overflowY: "auto",
              ...SCROLL_BAR_STYLE,
            }}
          >
            {[...Array(24)].map((_, index) => (
              <ListItem
                key={index}
                sx={{ display: "flex", alignItems: "center" }}
              >
                <Skeleton
                  variant="rounded"
                  height={25}
                  width={`${40 + ((index * 13) % 50)}%`}
                  sx={{ borderRadius: "14px" }}
                />
              </ListItem>
            ))}
          </List>
        </Box>
      )}

      {isListOpen && !loadingSearchResult && !errorSearch && (
        <Box sx={resultsPanelSx}>
          {searchQuery === "" && lastSearches.length > 0 && (
            <Typography
              sx={{
                px: 2,
                pb: 0.75,
                flexShrink: 0,
                color: (theme) => theme.palette.text.secondary,
                fontSize: "0.8rem",
                fontWeight: 600,
              }}
            >
              Recent searches
            </Typography>
          )}
          {searchQuery.trim() !== "" && resultsHeading}

          <List
            sx={{
              py: 0,
              px: 1,
              flex: 1,
              minHeight: 0,
              overflowY: "auto",
              ...SCROLL_BAR_STYLE,
            }}
          >
            {searchResults.length > 0
              ? searchResults.map((node: any) => renderListItem(node))
              : searchQuery === "" &&
                lastSearches.length > 0 &&
                lastSearches.map((node) => renderListItem(node, true))}
          </List>
        </Box>
      )}

      {errorSearch && isListOpen && (
        <Alert severity="error">
          There was an error searching through the ontology.
        </Alert>
      )}
    </Box>
  );
};

export default SearchSideBar;
