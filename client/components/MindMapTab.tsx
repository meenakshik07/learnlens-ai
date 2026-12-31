import {
  Background,
  Controls,
  type Edge,
  MarkerType,
  type Node,
  ReactFlow,
  type ReactFlowInstance,
} from '@xyflow/react';
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Image as ImageIcon,
  Languages,
  Loader2,
  Maximize2,
  Network,
  RefreshCw,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ExtractedPage,
  MindMapCacheMeta,
  MindMapNodeItem,
  MindMapResult,
  TargetLanguage,
  ThemeMode,
} from '../types';
import { toFriendlyAiError } from '../utils/errorMessage';
import {
  buildAccessibleMindMapOutline,
  downloadMindMapImage,
  downloadMindMapPdf,
  downloadMindMapTextOutline,
} from '../utils/exportPdf';
import { getClientLanguageMeta } from '../utils/languages';
import { buildAccessibleMathLabel, formatScientificText } from '../utils/mathFormat';
import {
  buildMindMapTranslationCacheKey,
  computeDocumentContentHash,
  getMindMapPageRangeKey,
  MINDMAP_PROMPT_VERSION,
} from '../utils/storage';
import { speakBrowserUtterance, stopBrowserUtterance } from '../utils/voice';
import { ReviewBadgeBar } from './ReviewBadgeBar';
import { RichMathText } from './RichMathText';

interface MindMapTabProps {
  documentTitle?: string;
  documentPages?: ExtractedPage[];
  mindmap?: MindMapResult;
  mindmapMeta?: MindMapCacheMeta;
  cachedTranslations?: Record<string, MindMapResult>;
  loading: boolean;
  error: string | null;
  reviewed: boolean;
  targetLanguage?: TargetLanguage;
  theme?: ThemeMode;
  onToggleReviewed: () => void;
  onGenerate: () => void;
  onCacheTranslatedMindMap?: (cacheKey: string, localizedMap: MindMapResult) => void;
}

interface TreeBranch {
  node: MindMapNodeItem;
  edgeLabel?: string;
  children: TreeBranch[];
}

function getLevelNodeStyle(depth: number, isRoot: boolean) {
  if (isRoot || depth === 0) {
    return {
      color: '#ffffff',
      background: '#0F766E',
      border: '1.5px solid #0F766E',
    };
  }
  if (depth === 1) {
    return {
      color: '#14213D',
      background: '#F0FDFA',
      border: '1.5px solid #0F766E',
    };
  }
  return {
    color: '#14213D',
    background: '#FFFFFF',
    border: '1.5px solid #CBD5E1',
  };
}

function buildFlowLayout(mindmap: MindMapResult): {
  flowNodes: Node[];
  flowEdges: Edge[];
  tree: TreeBranch | null;
} {
  const nodeMap = new Map<string, MindMapNodeItem>();
  for (const n of mindmap.nodes) {
    nodeMap.set(n.id, n);
  }

  const childrenMap = new Map<string, Array<{ targetId: string; label: string }>>();
  for (const e of mindmap.edges) {
    const list = childrenMap.get(e.source) || [];
    list.push({ targetId: e.target, label: e.label });
    childrenMap.set(e.source, list);
  }

  const root = nodeMap.get(mindmap.rootId) || mindmap.nodes[0];
  if (!root) return { flowNodes: [], flowEdges: [], tree: null };

  const levelBuckets = new Map<number, MindMapNodeItem[]>();
  const queue: Array<{ id: string; depth: number }> = [{ id: root.id, depth: 0 }];
  const visited = new Set<string>();

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current.id)) continue;
    visited.add(current.id);

    const item = nodeMap.get(current.id);
    if (!item) continue;

    const bucket = levelBuckets.get(current.depth) || [];
    bucket.push(item);
    levelBuckets.set(current.depth, bucket);

    const kids = childrenMap.get(current.id) || [];
    for (const k of kids) {
      if (!visited.has(k.targetId)) {
        queue.push({ id: k.targetId, depth: current.depth + 1 });
      }
    }
  }

  for (const n of mindmap.nodes) {
    if (!visited.has(n.id)) {
      const bucket = levelBuckets.get(1) || [];
      bucket.push(n);
      levelBuckets.set(1, bucket);
    }
  }

  const flowNodes: Node[] = [];
  const xSpacing = 260;
  const ySpacing = 155;

  for (const [depth, items] of levelBuckets.entries()) {
    const rowWidth = (items.length - 1) * xSpacing;
    const startX = -rowWidth / 2;

    items.forEach((item, idx) => {
      const isRoot = item.id === root.id;
      const levelColors = getLevelNodeStyle(depth, isRoot);

      flowNodes.push({
        id: item.id,
        position: { x: startX + idx * xSpacing, y: depth * ySpacing },
        ariaLabel: `${buildAccessibleMathLabel(item.label)}, page ${item.page}`,
        data: {
          label: `${formatScientificText(item.label)} (p. ${item.page})`,
        },
        style: {
          width: 'auto',
          minWidth: 200,
          maxWidth: 320,
          whiteSpace: 'normal',
          height: 'auto',
          padding: '12px 16px',
          borderRadius: '16px',
          fontSize: '14px',
          fontWeight: isRoot ? 600 : 500,
          lineHeight: 1.45,
          boxShadow: '0 2px 6px rgba(20, 33, 61, 0.08)',
          ...levelColors,
        },
      });
    });
  }

  const flowEdges: Edge[] = mindmap.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    label: e.label || undefined,
    type: 'smoothstep',
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: '#0F766E',
    },
    style: { stroke: '#0F766E', strokeWidth: 2 },
    labelStyle: { fontSize: 12, fill: '#14213D', fontWeight: 600 },
  }));

  const treeVisited = new Set<string>();
  const buildBranch = (nodeId: string, edgeLabel?: string): TreeBranch | null => {
    if (treeVisited.has(nodeId)) return null;
    const node = nodeMap.get(nodeId);
    if (!node) return null;
    treeVisited.add(nodeId);

    const kids = (childrenMap.get(nodeId) || [])
      .map((k) => buildBranch(k.targetId, k.label))
      .filter((b): b is TreeBranch => b !== null);

    return { node, edgeLabel, children: kids };
  };

  const tree = buildBranch(root.id);
  return { flowNodes, flowEdges, tree };
}

function NestedConceptList({
  branch,
  selectedId,
  onSelectNode,
}: {
  branch: TreeBranch;
  selectedId: string | null;
  onSelectNode: (node: MindMapNodeItem) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const hasChildren = branch.children.length > 0;
  const isSelected = selectedId === branch.node.id;

  return (
    <li
      role="treeitem"
      tabIndex={0}
      aria-expanded={hasChildren ? expanded : undefined}
      aria-label={`${branch.node.label}, page ${branch.node.page}`}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onSelectNode(branch.node);
        }
      }}
      className="space-y-2 outline-none focus:ring-2 focus:ring-[var(--accent-teal)] rounded-xl"
    >
      <div className="flex items-start gap-2">
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-label={expanded ? `Collapse ${branch.node.label}` : `Expand ${branch.node.label}`}
            className="mt-1 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] cursor-pointer shrink-0"
          >
            {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        ) : (
          <span className="w-9 shrink-0" aria-hidden="true" />
        )}

        <button
          type="button"
          onClick={() => onSelectNode(branch.node)}
          className={`flex-1 text-left rounded-xl border px-4 py-3 cursor-pointer ${
            isSelected
              ? 'bg-[var(--bg-callout)] border-[var(--accent-teal)]'
              : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-sm sm:text-base">
              <RichMathText text={branch.node.label} />
            </span>
            <span className="text-xs text-[var(--text-secondary)] tabular-nums">
              {branch.edgeLabel ? `${branch.edgeLabel} · ` : ''}p. {branch.node.page}
            </span>
          </div>
          <p className="text-sm text-[var(--text-secondary)] mt-1 leading-relaxed">
            <RichMathText text={branch.node.summary} />
          </p>
        </button>
      </div>

      {hasChildren && expanded && (
        <ul role="group" className="pl-6 sm:pl-8 space-y-2 border-l border-[var(--border-subtle)] ml-4">
          {branch.children.map((child) => (
            <NestedConceptList
              key={child.node.id}
              branch={child}
              selectedId={selectedId}
              onSelectNode={onSelectNode}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function MindMapTab({
  documentTitle = 'Chapter',
  documentPages,
  mindmap,
  mindmapMeta,
  cachedTranslations,
  loading,
  error,
  reviewed,
  targetLanguage = 'en-IN',
  theme = 'light',
  onToggleReviewed,
  onGenerate,
  onCacheTranslatedMindMap,
}: MindMapTabProps) {
  const [selectedNode, setSelectedNode] = useState<MindMapNodeItem | null>(null);
  const [localTranslatedMaps, setLocalTranslatedMaps] = useState<Record<string, MindMapResult>>({});
  const [translatingKey, setTranslatingKey] = useState<string | null>(null);
  const [translateMapError, setTranslateMapError] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const rfInstanceRef = useRef<ReactFlowInstance | null>(null);
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const failedKeysRef = useRef<Set<string>>(new Set());

  const mapLang = targetLanguage;
  const langMeta = getClientLanguageMeta(mapLang);

  const docHash = useMemo(
    () =>
      mindmapMeta?.docHash ||
      (documentPages && documentPages.length > 0
        ? computeDocumentContentHash(documentPages)
        : mindmap?.documentId || 'doc'),
    [documentPages, mindmap?.documentId, mindmapMeta?.docHash]
  );

  const pageRange = useMemo(
    () =>
      mindmapMeta?.pageRange ||
      (documentPages && documentPages.length > 0 ? getMindMapPageRangeKey(documentPages) : '1-1'),
    [documentPages, mindmapMeta?.pageRange]
  );

  const activeCacheKey = useMemo(
    () =>
      buildMindMapTranslationCacheKey({
        docHash,
        pageRange,
        targetLanguage: mapLang,
        promptVersion: MINDMAP_PROMPT_VERSION,
      }),
    [docHash, mapLang, pageRange]
  );

  const cachedTranslatedMap =
    mapLang !== 'en-IN'
      ? cachedTranslations?.[activeCacheKey] || localTranslatedMaps[activeCacheKey]
      : undefined;

  // Always show English mind map immediately until the translated map is ready
  const displayedMindmap = cachedTranslatedMap || mindmap;
  const translatingMap = Boolean(translatingKey === activeCacheKey && !cachedTranslatedMap);

  const { flowNodes, flowEdges, tree } = useMemo(() => {
    if (!displayedMindmap) return { flowNodes: [], flowEdges: [], tree: null };
    return buildFlowLayout(displayedMindmap);
  }, [displayedMindmap]);

  const runTranslateMindMap = useCallback(
    async (nextLang: TargetLanguage, bypassFailedCheck = false) => {
      if (!mindmap || nextLang === 'en-IN') return;
      const cacheKey = buildMindMapTranslationCacheKey({
        docHash,
        pageRange,
        targetLanguage: nextLang,
        promptVersion: MINDMAP_PROMPT_VERSION,
      });

      if (cachedTranslations?.[cacheKey] || localTranslatedMaps[cacheKey]) {
        setTranslateMapError(null);
        return;
      }

      if (!bypassFailedCheck && failedKeysRef.current.has(cacheKey)) {
        return;
      }
      if (inFlightKeysRef.current.has(cacheKey)) {
        return;
      }

      inFlightKeysRef.current.add(cacheKey);
      failedKeysRef.current.delete(cacheKey);
      setTranslatingKey(cacheKey);
      setTranslateMapError(null);

      const tStart = performance.now();
      try {
        const res = await fetch('/api/learning/mindmap-translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mindmap,
            targetLanguage: nextLang,
            geminiMapSec: mindmapMeta?.geminiMapSec,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          mindmap?: MindMapResult;
          providerUsed?: string;
          timing?: { geminiMapSec?: number; sarvamTranslateSec?: number; totalSec?: number };
          error?: { message?: string };
        };
        if (!res.ok || !data.mindmap) {
          throw new Error(data.error?.message || 'Could not translate mind map.');
        }

        const sarvamSec =
          data.timing?.sarvamTranslateSec ?? Number(((performance.now() - tStart) / 1000).toFixed(2));
        const geminiSec = data.timing?.geminiMapSec ?? mindmapMeta?.geminiMapSec ?? 0;
        const totalSec = data.timing?.totalSec ?? Number((geminiSec + sarvamSec).toFixed(2));
        console.info(
          `[MindMap Timing] lang=${nextLang} | Gemini map generation: ${geminiSec}s | Sarvam translation: ${sarvamSec}s | Total: ${totalSec}s | provider=${data.providerUsed || 'sarvam'}`
        );

        setLocalTranslatedMaps((prev) => ({ ...prev, [cacheKey]: data.mindmap! }));
        onCacheTranslatedMindMap?.(cacheKey, data.mindmap!);
      } catch (err) {
        failedKeysRef.current.add(cacheKey);
        setTranslateMapError(toFriendlyAiError(err));
      } finally {
        inFlightKeysRef.current.delete(cacheKey);
        setTranslatingKey((prev) => (prev === cacheKey ? null : prev));
      }
    },
    [
      cachedTranslations,
      docHash,
      localTranslatedMaps,
      mindmap,
      mindmapMeta?.geminiMapSec,
      onCacheTranslatedMindMap,
      pageRange,
    ]
  );

  // Trigger non-blocking background label translation whenever a non-English language is active and uncached
  useEffect(() => {
    setTranslateMapError(null);
    if (!mindmap || mapLang === 'en-IN' || cachedTranslatedMap) return;
    void runTranslateMindMap(mapLang);
  }, [mindmap, mapLang, cachedTranslatedMap, runTranslateMindMap]);

  if (loading) {
    return (
      <div className="ll-card p-8 space-y-5" aria-busy="true">
        <div className="ll-skeleton h-6 w-56" />
        <div className="ll-skeleton h-80 w-full" />
        <p className="text-sm text-[var(--text-secondary)]">Mapping key concepts and page links…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="ll-card rounded-2xl p-6 border-[var(--danger-border)] space-y-4">
        <div className="flex items-start gap-3 text-[var(--danger-text)]">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 className="font-display font-semibold text-lg">Could not build mind map</h2>
            <p className="text-sm mt-1">{error}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onGenerate}
          className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-[var(--accent-teal)] rounded-xl cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          <span>Try again</span>
        </button>
      </div>
    );
  }

  if (!displayedMindmap) {
    return (
      <div className="ll-card rounded-2xl p-10 text-center space-y-4">
        <Network className="w-8 h-8 text-[var(--accent-teal)] mx-auto" aria-hidden="true" />
        <div className="max-w-lg mx-auto space-y-1.5">
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            Concept mind map
          </h2>
          <p className="text-base text-[var(--text-secondary)]">
            Visualize how concepts, components, and equations connect across your uploaded chapter, with multilingual labels, exports, and a keyboard-accessible outline.
          </p>
        </div>
        <button
          type="button"
          onClick={onGenerate}
          className="inline-flex items-center gap-2 min-h-[44px] px-6 py-2.5 text-sm font-semibold text-white bg-[var(--accent-teal)] rounded-xl cursor-pointer"
        >
          Generate mind map
        </button>
      </div>
    );
  }

  const activeDetail =
    (selectedNode ? displayedMindmap.nodes.find((n) => n.id === selectedNode.id) : null) ||
    displayedMindmap.nodes[0] ||
    null;

  return (
    <div className="space-y-6">
      <div className="ll-card rounded-2xl p-6 space-y-4">
        <ReviewBadgeBar
          reviewed={reviewed}
          onToggle={onToggleReviewed}
          contextLabel={`${displayedMindmap.nodes.length} concepts · ${displayedMindmap.edges.length} links`}
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Languages className="w-4 h-4 text-[var(--accent-teal)]" aria-hidden="true" />
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              Language: <strong className="text-[var(--text-primary)]">{langMeta.nativeName}</strong>
            </span>
            {translatingMap && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-teal-text)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> Translating labels…
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                stopBrowserUtterance();
                speakBrowserUtterance({
                  text: buildAccessibleMindMapOutline(displayedMindmap),
                  lang: mapLang,
                  allowCrossLocaleFallback: true,
                });
              }}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
              <span>Listen Walkthrough</span>
            </button>

            <button
              type="button"
              onClick={() => downloadMindMapImage(displayedMindmap, documentTitle)}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <ImageIcon className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
              <span>PNG</span>
            </button>

            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => {
                setExportingPdf(true);
                void downloadMindMapPdf(documentTitle, displayedMindmap).finally(() =>
                  setExportingPdf(false)
                );
              }}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
              <span>{exportingPdf ? 'PDF...' : 'PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => downloadMindMapTextOutline(documentTitle, displayedMindmap)}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
              <span>Outline</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setLocalTranslatedMaps({});
                failedKeysRef.current.clear();
                setSelectedNode(null);
                onGenerate();
              }}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Regenerate</span>
            </button>
          </div>
        </div>
        {translateMapError && (
          <div role="alert" className="p-3 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-sm text-[var(--danger-text)] flex flex-wrap items-center justify-between gap-2">
            <span>{translateMapError}</span>
            <button
              type="button"
              onClick={() => void runTranslateMindMap(mapLang, true)}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-[var(--accent-teal)] text-white text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Try again</span>
            </button>
          </div>
        )}
      </div>

      {/* React Flow Diagram */}
      <div className="ll-card rounded-2xl overflow-hidden">
        <div className="px-6 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
            Visual concept graph
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            {activeDetail && (
              <span className="text-xs sm:text-sm text-[var(--text-secondary)] tabular-nums">
                Selected:{' '}
                <strong className="text-[var(--text-primary)]">
                  <RichMathText text={activeDetail.label} />
                </strong>{' '}
                (p. {activeDetail.page})
              </span>
            )}
            <button
              type="button"
              onClick={() => rfInstanceRef.current?.fitView({ padding: 0.2, duration: 200 })}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[var(--accent-teal-text)] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Fit to screen</span>
            </button>
          </div>
        </div>

        <div
          className="h-[460px] w-full"
          style={{ backgroundColor: theme === 'dark' ? '#0F172A' : '#FAF8F4' }}
        >
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            fitView
            fitViewOptions={{ padding: 0.2, minZoom: 0.5, maxZoom: 1.5 }}
            onInit={(instance) => {
              rfInstanceRef.current = instance;
              setTimeout(() => {
                instance.fitView({ padding: 0.2, duration: 150 });
              }, 50);
            }}
            onNodeClick={(_event, flowNode) => {
              const found = displayedMindmap.nodes.find((n) => n.id === flowNode.id);
              if (found) setSelectedNode(found);
            }}
          >
            <Background color={theme === 'dark' ? '#334155' : '#D8D2C4'} gap={24} size={1} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>

        {activeDetail && (
          <div className="px-6 py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-display font-semibold text-base">
                <RichMathText text={activeDetail.label} />
              </h4>
              <span className="px-3 py-1 rounded-full bg-[var(--bg-subtle)] text-xs font-semibold tabular-nums">
                p. {activeDetail.page}
              </span>
            </div>
            <p className="text-base text-[var(--text-secondary)] mt-1">
              <RichMathText text={activeDetail.summary} />
            </p>
          </div>
        )}
      </div>

      {/* Keyboard-friendly nested list */}
      <section aria-label="Keyboard-accessible concept outline" className="ll-card rounded-2xl p-6 space-y-4">
        <div>
          <h3 className="font-display text-lg font-semibold">Keyboard-friendly concept list</h3>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Navigate branches with Tab and Enter/Space. Collapse or expand subtopics anytime.
          </p>
        </div>

        {tree ? (
          <ul role="tree" aria-label="Concept tree" className="space-y-3">
            <NestedConceptList
              branch={tree}
              selectedId={activeDetail?.id ?? null}
              onSelectNode={(n) => setSelectedNode(n)}
            />
          </ul>
        ) : (
          <p className="text-sm text-[var(--text-secondary)]">No concepts available.</p>
        )}
      </section>
    </div>
  );
}
