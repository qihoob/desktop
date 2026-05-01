import React from 'react';
import { createRoot } from 'react-dom/client';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { antdTheme } from './styles/theme';
import { App } from './App';
import { RecorderOverlayApp } from './RecorderOverlayApp';
import './styles/global.css';

const isRecorderOverlay = window.location.hash === '#recorder-overlay';
document.body.classList.toggle('recorder-overlay-body', isRecorderOverlay);

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ConfigProvider theme={antdTheme} locale={zhCN}>
      {isRecorderOverlay ? <RecorderOverlayApp /> : <App />}
    </ConfigProvider>
  </React.StrictMode>,
);
