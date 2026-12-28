import { showNotice } from '../utils/erpFeedback.js';
import { createContext, useContext } from 'react';

// Keep standalone document windows functional when there is no ERP frame.
export const DashboardToastContext = createContext((text, severity) => { showNotice(text, severity); });

export function useDashboardToast() {
  return useContext(DashboardToastContext);
}
