import { useEffect, useState } from 'react';
import { applyTheme, readTheme } from '../data/theme';

export function useTheme() {
  const [isDarkMode, setIsDarkMode] = useState(readTheme);
  useEffect(() => { applyTheme(isDarkMode); }, [isDarkMode]);
  return [isDarkMode, setIsDarkMode];
}
