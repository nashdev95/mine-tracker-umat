/**
 * SyncedMapView
 *
 * Two Leaflet maps side by side that stay pan/zoom synced.
 *
 * Left  = Google Hybrid satellite (current reference)
 * Right = heatmap overlay + AOI outline, with a toggle to swap the basemap
 *         between current Google Hybrid and the actual T1 Sentinel-2 imagery
 *         from the analysis baseline period.
 */
import { useEffect, useRef, useState } from 'react';
import { MapContainer, TileLayer, ZoomControl, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Polygon } from 'geojson';

const GOOGLE_HYBRID = 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}';
const ESRI_ROADS    = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}';

// ── Types ─────────────────────────────────────────────────────────────────────

interface SyncedMapViewProps {
  center:       [number, number];
  zoom:         number;
  tileUrl:      string;           // NDVI change heatmap tiles
  t1TileUrl:    string;           // Sentinel-2 T1 true-colour tiles (may be empty)
  aoiGeojson:   Polygon | null;
  analysisMode: 'DEGRADATION' | 'RECLAMATION';
}

type RightBasemap = 'current' | 't1';

// ── Map syncer ────────────────────────────────────────────────────────────────

interface MapSyncerProps {
  siblingRef: React.MutableRefObject<L.Map | null>;
  selfRef:    React.MutableRefObject<L.Map | null>;
}

function MapSyncer({ siblingRef, selfRef }: MapSyncerProps) {
  const map        = useMap();
  const syncingRef = useRef(false);

  useEffect(() => { selfRef.current = map; }, [map, selfRef]);

  useMapEvents({
    moveend() {
      if (syncingRef.current) return;
      const sibling = siblingRef.current;
      if (!sibling) return;
      syncingRef.current = true;
      sibling.setView(map.getCenter(), map.getZoom(), { animate: false });
      syncingRef.current = false;
    },
  });
  return null;
}

// ── AOI polygon overlay ───────────────────────────────────────────────────────

function AoiOverlay({ geojson }: { geojson: Polygon }) {
  const map = useMap();
  useEffect(() => {
    const latlngs = geojson.coordinates[0]!.map(c => L.latLng(c[1]!, c[0]!));
    const poly = L.polygon(latlngs, {
      color: '#facc15', weight: 2.5, fill: false, dashArray: '6 3',
    });
    poly.addTo(map);
    map.fitBounds(L.latLngBounds(latlngs), { padding: [60, 60] });
    return () => { poly.remove(); };
  }, [map, geojson]);
  return null;
}

// ── Main export ───────────────────────────────────────────────────────────────

export function SyncedMapView({
  center,
  zoom,
  tileUrl,
  t1TileUrl,
  aoiGeojson,
  analysisMode,
}: SyncedMapViewProps) {
  const leftMapRef  = useRef<L.Map | null>(null);
  const rightMapRef = useRef<L.Map | null>(null);
  const [rightBasemap, setRightBasemap] = useState<RightBasemap>('current');

  const isDeg       = analysisMode === 'DEGRADATION';
  const hasT1Tile   = !!t1TileUrl;
  const useT1       = rightBasemap === 't1' && hasT1Tile;

  return (
    <div className="flex h-full w-full overflow-hidden">

      {/* ── LEFT: current satellite basemap ─────────────────────── */}
      <div className="flex-1 relative min-w-0">
        <div className="absolute top-2 left-2 z-[1000] bg-slate-900/80 text-slate-300 text-xs px-2 py-1 rounded border border-slate-700 pointer-events-none select-none">
          Current satellite
        </div>
        <MapContainer center={center} zoom={zoom}
          style={{ height: '100%', width: '100%' }}
          scrollWheelZoom zoomControl={false} attributionControl={false} doubleClickZoom={false}>
          <TileLayer url={GOOGLE_HYBRID} attribution="&copy; Google" maxZoom={20} />
          <TileLayer url={ESRI_ROADS}    attribution="&copy; Esri"   maxZoom={20} opacity={0.85} />
          {aoiGeojson && <AoiOverlay geojson={aoiGeojson} />}
          <MapSyncer selfRef={leftMapRef} siblingRef={rightMapRef} />
        </MapContainer>
      </div>

      {/* Divider */}
      <div className="w-0.5 bg-slate-600 flex-shrink-0 relative z-10">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-slate-700 border border-slate-500 text-slate-400 text-[10px] px-1.5 py-0.5 rounded whitespace-nowrap select-none">
          SYNC
        </div>
      </div>

      {/* ── RIGHT: basemap toggle + heatmap overlay + AOI ───────── */}
      <div className="flex-1 relative min-w-0">

        {/* Top-left: basemap toggle */}
        <div className="absolute top-2 left-2 z-[1000] flex flex-col gap-1.5">
          {/* Overlay label */}
          <div className="bg-slate-900/80 text-xs px-2 py-1 rounded border pointer-events-none select-none"
            style={{ color: isDeg ? '#f87171' : '#34d399', borderColor: isDeg ? '#7f1d1d' : '#064e3b' }}>
            {isDeg ? 'Degradation overlay' : 'Reclamation overlay'}
          </div>

          {/* Basemap toggle pill */}
          <div className="flex rounded overflow-hidden border border-slate-600 text-[10px] font-semibold shadow-lg">
            <button
              onClick={() => setRightBasemap('current')}
              className={`px-2 py-1 transition ${
                rightBasemap === 'current'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-800 text-slate-400 hover:bg-slate-700'
              }`}
              title="Show current Google satellite imagery"
            >
              Current
            </button>
            <button
              onClick={() => setRightBasemap('t1')}
              disabled={!hasT1Tile}
              className={`px-2 py-1 transition ${
                rightBasemap === 't1'
                  ? 'bg-amber-600 text-white'
                  : hasT1Tile
                    ? 'bg-slate-800 text-slate-400 hover:bg-slate-700'
                    : 'bg-slate-800 text-slate-600 cursor-not-allowed'
              }`}
              title={hasT1Tile ? 'Show Sentinel-2 imagery from the T1 baseline period' : 'T1 Sentinel-2 tile unavailable'}
            >
              T1 Sentinel-2
            </button>
          </div>

          {/* Contextual hint under toggle */}
          {useT1 && (
            <div className="bg-amber-950/80 border border-amber-800 text-amber-300 text-[10px] px-2 py-1 rounded max-w-[180px] leading-snug">
              Showing actual satellite imagery from the T1 baseline period
            </div>
          )}
          {!hasT1Tile && (
            <div className="bg-slate-800/80 border border-slate-600 text-slate-500 text-[10px] px-2 py-1 rounded max-w-[180px] leading-snug">
              T1 tile unavailable (re-run analysis to generate)
            </div>
          )}
        </div>

        {/* Bottom-right: legend */}
        <div className="absolute bottom-6 right-2 z-[1000] bg-slate-900/80 text-xs px-2 py-1.5 rounded border border-slate-700 space-y-1 pointer-events-none select-none">
          <div className="flex items-center gap-1.5 text-slate-300">
            <span className="w-3 h-3 rounded-sm bg-red-500 inline-block flex-shrink-0"></span>
            Vegetation loss
          </div>
          <div className="flex items-center gap-1.5 text-slate-300">
            <span className="w-3 h-3 rounded-sm bg-emerald-500 inline-block flex-shrink-0"></span>
            Vegetation gain
          </div>
          <div className="flex items-center gap-1.5 text-slate-300">
            <span className="w-3 h-1 border-t-2 border-dashed border-yellow-400 inline-block flex-shrink-0"></span>
            AOI boundary
          </div>
          {useT1 && (
            <div className="text-amber-400 text-[10px] pt-0.5 border-t border-slate-700">
              Basemap: T1 Sentinel-2
            </div>
          )}
        </div>

        <MapContainer center={center} zoom={zoom}
          style={{ height: '100%', width: '100%' }}
          scrollWheelZoom zoomControl={false} doubleClickZoom={false}>

          {/* Zoom control at bottom-left so it does not clash with the toggle buttons at top-left */}
          <ZoomControl position="bottomleft" />

          {/* Zoom control at bottom-left so it does not clash with the toggle buttons at top-left */}
          <ZoomControl position="bottomleft" />

          {/* Basemap layers — swap based on toggle */}
          {useT1 ? (
            // T1 Sentinel-2 true-colour tiles as the basemap
            <TileLayer url={t1TileUrl} attribution="Sentinel-2 T1 (GEE)" maxZoom={20} />
          ) : (
            // Current Google Hybrid satellite
            <>
              <TileLayer url={GOOGLE_HYBRID} attribution="&copy; Google" maxZoom={20} />
              <TileLayer url={ESRI_ROADS}    attribution="&copy; Esri"   maxZoom={20} opacity={0.85} />
            </>
          )}

          {/* NDVI change heatmap — always on top */}
          <TileLayer url={tileUrl} opacity={0.85} />

          {aoiGeojson && <AoiOverlay geojson={aoiGeojson} />}
          <MapSyncer selfRef={rightMapRef} siblingRef={leftMapRef} />
        </MapContainer>
      </div>

    </div>
  );
}