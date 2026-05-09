import React from 'react';
import { createRoot } from 'react-dom/client';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { antdTheme } from './styles/theme';
import { App } from './App';
import { RecorderOverlayApp } from './RecorderOverlayApp';
import { DrawFrameApp } from './DrawFrameApp';
import { ExecutionOverlayApp } from './ExecutionOverlayApp';
import './styles/global.css';

const hash = window.location.hash;
const isRecorderOverlay = hash === '#recorder-overlay';
const isDrawFrame = hash === '#draw-frame';
const isExecutionOverlay = hash === '#execution-overlay';

document.body.classList.toggle('recorder-overlay-body', isRecorderOverlay || isExecutionOverlay);
document.body.classList.toggle('draw-frame-body', isDrawFrame);

function RootApp(): React.ReactElement {
  if (isRecorderOverlay) return <RecorderOverlayApp />;
  if (isDrawFrame) return <DrawFrameApp />;
  if (isExecutionOverlay) return <ExecutionOverlayApp />;
  return <App />;
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ConfigProvider theme={antdTheme} locale={zhCN}>
      <RootApp />
    </ConfigProvider>
  </React.StrictMode>,
);
