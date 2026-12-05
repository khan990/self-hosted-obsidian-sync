// The only file that imports Excalidraw, so that its code is loaded only when a drawing is opened.

import '@excalidraw/excalidraw/index.css';

import { memo, useMemo } from 'react';
import { Excalidraw } from '@excalidraw/excalidraw';
import Box from '@mui/material/Box';
import type { Scene, SceneElement } from '../lib/excalidraw-file.ts';
import type { CanvasApi } from './DrawingView.tsx';

// Files are opened and saved by the editor around the canvas, not from inside it.
const UI = { canvasActions: { loadScene: false, saveToActiveFile: false, saveAsImage: true, export: false as const, toggleTheme: false } };

/**
 * Memoised, and given callbacks that never change: the canvas reports a change after
 * every one of its own renders, so a render caused by that report would never end.
 */
export default memo(ExcalidrawCanvas);

function ExcalidrawCanvas(props: {
  scene: Scene;
  viewOnly: boolean;
  onApi: (api: CanvasApi) => void;
  onChange: (elements: readonly SceneElement[]) => void;
}) {
  const { scene } = props;
  const initial = useMemo(
    () => ({
      elements: scene.elements as never,
      appState: { viewBackgroundColor: (scene.appState.viewBackgroundColor as string) ?? '#ffffff' },
      files: scene.files as never,
      scrollToContent: true,
    }),
    [scene],
  );
  return (
    <Box sx={{ position: 'absolute', inset: 0 }}>
      <Excalidraw
        initialData={initial}
        viewModeEnabled={props.viewOnly}
        excalidrawAPI={(api) => props.onApi(api as unknown as CanvasApi)}
        onChange={(elements) => props.onChange(elements as unknown as readonly SceneElement[])}
        UIOptions={UI}
      />
    </Box>
  );
}
