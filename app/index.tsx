import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Redirect } from 'expo-router';
import { supabase } from '../lib/supabase';
import { useTheme } from '../components/ui/ThemeProvider';
import type { Theme } from '../components/ui/theme';

export default function Index() {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [target, setTarget] = useState<"/app" | "/auth/sign-in" | null>(null);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setTarget(data.session ? "/app" : "/auth/sign-in");
    }).catch(() => {
      if (active) setTarget("/auth/sign-in");
    });
    return () => { active = false; };
  }, []);

  if (!target) {
    return (
      <View style={styles.loadingScreen}>
        <ActivityIndicator size="large" color={theme.colors.accent} />
      </View>
    );
  }

  return <Redirect href={target} />;
}

function createStyles(theme: Theme) {
  return StyleSheet.create({
  loadingScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.bg,
  },
  });
}
