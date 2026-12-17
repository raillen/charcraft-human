import React, { createContext, useContext } from 'react';

export interface InteractiveDragContextValue {
  /** Called when a user starts dragging a slider or continuous picker. */
  beginDrag: () => void;
  /** Called when a user releases a slider or finishes a continuous edit. */
  endDrag: () => void;
}

const NOOP = () => {};

const InteractiveDragContext = createContext<InteractiveDragContextValue>({
  beginDrag: NOOP,
  endDrag: NOOP,
});

export const InteractiveDragProvider: React.FC<{
  value: InteractiveDragContextValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <InteractiveDragContext.Provider value={value}>{children}</InteractiveDragContext.Provider>
);

export function useInteractiveDrag(): InteractiveDragContextValue {
  return useContext(InteractiveDragContext);
}
