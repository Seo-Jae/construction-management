import { createContext, useContext } from 'react';

// Keep standalone document windows functional when there is no ERP frame.
export const DashboardToastContext = createContext((text) => window.alert(text));

export function useDashboardToast() {
  return useContext(DashboardToastContext);
}
