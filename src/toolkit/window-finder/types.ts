export interface WindowInfo {
  hwnd: bigint;
  title: string;
  className: string;
  pid: number;
  visible: boolean;
}

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}
