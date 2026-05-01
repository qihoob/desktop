import React, { useEffect } from 'react';
import { message } from 'antd';
import { loadStudioPacks } from '../api';
import { useStudioStore } from '../store';
import { PackSidebar } from './PackSidebar';
import { PackStepList } from './PackStepList';
import { COLOR } from '../../styles/theme';

export function PackTab(): React.ReactElement {
  const activeGroupId = useStudioStore((state) => state.activeGroupId);
  const setPacks = useStudioStore((state) => state.setPacks);

  useEffect(() => {
    if (!activeGroupId) return;
    void loadStudioPacks().then((list) => {
      setPacks(list);
    }).catch(() => { void message.error('加载 Pack 列表失败'); });
  }, [activeGroupId, setPacks]);

  return (
    <div style={{ display: 'flex', height: '100%', background: COLOR.bgBase, overflow: 'hidden' }}>
      <PackSidebar />
      <PackStepList />
    </div>
  );
}
