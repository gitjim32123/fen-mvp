import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Camera, type CameraRef, Map, Marker } from "@maplibre/maplibre-react-native";
import { getWebMapConfig, isMapLibreWebConfigured } from "../../lib/mapProvider";
import { preparePublicBrowseJobPoints, type PublicBrowseJobPoint } from "../../lib/mapPrivacy";
import type { Job } from "../../lib/types";
import { useTheme } from "../ui/ThemeProvider";
import type { Theme } from "../ui/theme";
import BrowseMapBase, { type BrowseMapProps } from "./BrowseMapBase";

const DEFAULT_CENTER: [number, number] = [-1.14, 53.52];

export default function NativeStreetBrowseMap(props: BrowseMapProps) {
  const config = getWebMapConfig();
  const [providerFailed, setProviderFailed] = useState(false);

  if (!isMapLibreWebConfigured(config) || providerFailed) {
    return <BrowseMapBase {...props} />;
  }

  return (
    <NativeMapLibreBrowseMap
      {...props}
      styleUrl={config.styleUrl as string}
      attribution={config.attribution}
      onProviderFailure={() => setProviderFailed(true)}
    />
  );
}

function NativeMapLibreBrowseMap({
  jobs,
  selectedId,
  loading = false,
  errorText,
  onJobPress,
  onJobSelect,
  onOpenJob,
  styleUrl,
  attribution,
  onProviderFailure,
}: BrowseMapProps & {
  styleUrl: string;
  attribution: string | null;
  onProviderFailure: () => void;
}) {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const cameraRef = useRef<CameraRef>(null);
  const [points, setPoints] = useState<PublicBrowseJobPoint<Job>[]>([]);
  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null);
  const activeId = selectedId !== undefined ? selectedId : localSelectedId;
  const selectedPoint = activeId ? points.find(({ job }) => job.id === activeId) ?? null : null;

  useEffect(() => {
    let active = true;
    preparePublicBrowseJobPoints(jobs).then((nextPoints) => {
      if (active) setPoints(nextPoints);
    });
    return () => {
      active = false;
    };
  }, [jobs]);

  useEffect(() => {
    if (!points.length) return;
    if (points.length === 1) {
      cameraRef.current?.easeTo({
        center: [points[0].point.longitude, points[0].point.latitude],
        zoom: 11,
        duration: 450,
      });
      return;
    }
    const longitudes = points.map(({ point }) => point.longitude);
    const latitudes = points.map(({ point }) => point.latitude);
    cameraRef.current?.fitBounds(
      [Math.min(...longitudes), Math.min(...latitudes), Math.max(...longitudes), Math.max(...latitudes)],
      { padding: { top: 84, right: 42, bottom: 84, left: 42 }, duration: 500 }
    );
  }, [points]);

  useEffect(() => {
    if (!selectedPoint) return;
    cameraRef.current?.easeTo({
      center: [selectedPoint.point.longitude, selectedPoint.point.latitude],
      zoom: 11,
      duration: 450,
    });
  }, [selectedPoint]);

  function selectJob(jobId: string) {
    setLocalSelectedId(jobId);
    onJobSelect?.(jobId);
  }

  function clearSelection() {
    setLocalSelectedId(null);
    onJobSelect?.(null);
  }

  function openJob(jobId: string) {
    onOpenJob?.(jobId);
    onJobPress?.(jobId);
  }

  return (
    <View style={styles.shell}>
      <View style={styles.mapArea}>
        <Map
          style={StyleSheet.absoluteFill}
          mapStyle={styleUrl}
          attribution={false}
          logo={false}
          onDidFailLoadingMap={onProviderFailure}
        />
        <Camera
          ref={cameraRef}
          initialViewState={{ center: DEFAULT_CENTER, zoom: 9.2 }}
          minZoom={5}
          maxZoom={18}
        />
        {points.map(({ job, area, point }) => {
          const selected = job.id === activeId;
          return (
            <Marker
              key={job.id}
              id={`job-${job.id}`}
              lngLat={[point.longitude, point.latitude]}
              anchor="bottom"
              onPress={() => selectJob(job.id)}
            >
              <View style={[styles.marker, selected && styles.markerSelected]}>
                <Text style={[styles.markerText, selected && styles.markerTextSelected]} numberOfLines={1}>
                  {typeof job.budget_gbp === "number" ? `£${job.budget_gbp}` : area}
                </Text>
              </View>
            </Marker>
          );
        })}

        <View style={styles.topBar} pointerEvents="box-none">
          <View style={styles.titlePill}>
            <Text style={styles.mapTitle}>Street map preview</Text>
            <Text style={styles.mapSubtle}>Approximate public areas. Exact addresses hidden.</Text>
          </View>
        </View>

        {loading || errorText || (jobs.length > 0 && points.length === 0) ? (
          <View style={styles.stateOverlay} pointerEvents="none">
            <Text style={styles.stateTitle}>
              {loading ? "Loading jobs..." : errorText ? "Map unavailable" : "Area pins unavailable"}
            </Text>
            <Text style={styles.stateText}>
              {loading ? "Refreshing nearby open jobs." : errorText || "Open jobs still need a mappable postcode district."}
            </Text>
          </View>
        ) : null}

        {selectedPoint ? (
          <View style={styles.selectionCard}>
            <View style={styles.selectionCopy}>
              <Text style={styles.selectionArea}>{selectedPoint.area} area</Text>
              <Text style={styles.selectionTitle} numberOfLines={2}>{selectedPoint.job.title}</Text>
              <Text style={styles.selectionPrivacy}>Shown at postcode-district precision</Text>
            </View>
            <View style={styles.selectionActions}>
              <Pressable onPress={clearSelection} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Close selected job preview">
                <Ionicons name="close" size={18} color={theme.colors.text} />
              </Pressable>
              <Pressable onPress={() => openJob(selectedPoint.job.id)} style={styles.openButton} accessibilityRole="button" accessibilityLabel={`Open ${selectedPoint.job.title}`}>
                <Text style={styles.openButtonText}>Open job</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={styles.hint} pointerEvents="none">
            <Text style={styles.hintText}>Select a pin for job details</Text>
          </View>
        )}

        {attribution ? <Text style={styles.attribution} numberOfLines={1}>{attribution}</Text> : null}
      </View>
    </View>
  );
}

function createStyles(theme: Theme) {
  return StyleSheet.create({
    shell: { overflow: "hidden", borderRadius: 22, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
    mapArea: { height: 500, minHeight: 420, overflow: "hidden" },
    topBar: { position: "absolute", top: 12, left: 12, right: 12, flexDirection: "row" },
    titlePill: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 14, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
    mapTitle: { color: theme.colors.text, fontSize: 14, fontWeight: "800" },
    mapSubtle: { color: theme.colors.muted, fontSize: 11, marginTop: 2 },
    marker: { minWidth: 48, maxWidth: 92, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 16, backgroundColor: theme.colors.surface, borderWidth: 2, borderColor: theme.colors.accent },
    markerSelected: { backgroundColor: theme.colors.accent, transform: [{ scale: 1.08 }] },
    markerText: { color: theme.colors.text, fontSize: 11, fontWeight: "800", textAlign: "center" },
    markerTextSelected: { color: theme.colors.accentText },
    stateOverlay: { position: "absolute", top: "42%", alignSelf: "center", maxWidth: "82%", paddingHorizontal: 18, paddingVertical: 14, borderRadius: 16, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
    stateTitle: { color: theme.colors.text, fontSize: 14, fontWeight: "800", textAlign: "center" },
    stateText: { color: theme.colors.muted, fontSize: 12, marginTop: 4, textAlign: "center" },
    selectionCard: { position: "absolute", left: 12, right: 12, bottom: 28, padding: 14, borderRadius: 18, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, flexDirection: "row", alignItems: "center", gap: 12 },
    selectionCopy: { flex: 1 },
    selectionArea: { color: theme.colors.accent, fontSize: 11, fontWeight: "800", textTransform: "uppercase" },
    selectionTitle: { color: theme.colors.text, fontSize: 16, fontWeight: "800", marginTop: 3 },
    selectionPrivacy: { color: theme.colors.muted, fontSize: 11, marginTop: 4 },
    selectionActions: { alignItems: "flex-end", gap: 8 },
    iconButton: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: theme.colors.border },
    openButton: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 12, backgroundColor: theme.colors.accent },
    openButtonText: { color: theme.colors.accentText, fontSize: 12, fontWeight: "800" },
    hint: { position: "absolute", bottom: 28, alignSelf: "center", paddingHorizontal: 13, paddingVertical: 8, borderRadius: 14, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
    hintText: { color: theme.colors.muted, fontSize: 11, fontWeight: "700" },
    attribution: { position: "absolute", right: 7, bottom: 5, maxWidth: "70%", color: theme.colors.muted, fontSize: 9, backgroundColor: theme.colors.surface },
  });
}
