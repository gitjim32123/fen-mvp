import { ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Redirect, useFocusEffect } from "expo-router";
import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Platform, View } from "react-native";
import { LoadingState } from "../../components/ui/Premium";
import {
  BrandedAppBackground,
  TabBotanicalFlourish,
} from "../../components/ui/BrandedBackground";
import { useTheme } from "../../components/ui/ThemeProvider";
import { supabase } from "../../lib/supabase";
import { getActivitySummary, type ActivitySummary } from "../../lib/activitySummary";

const emptySummary: ActivitySummary = {
  myJobsBadge: 0,
  messagesBadge: 0,
  pendingApplicants: 0,
  workerActions: 0,
  recentMessages: 0,
};

function badgeValue(count: number) {
  return count > 0 ? count : undefined;
}

function BrandedTabIcon({
  name,
  color,
  size,
  focused,
}: {
  name: ComponentProps<typeof Ionicons>["name"];
  color: string;
  size: number;
  focused: boolean;
}) {
  return (
    <View style={{ width: size + 10, height: size + 10, alignItems: "center", justifyContent: "center" }}>
      {focused ? <TabBotanicalFlourish /> : null}
      <Ionicons name={name} size={size} color={color} />
    </View>
  );
}

function AppTabs({ summary }: { summary: ActivitySummary }) {
  const theme = useTheme();
  const tabStyle = useMemo(() => ({
    backgroundColor: theme.colors.surface,
    borderTopColor: theme.colors.brandGreenSoft,
    borderTopWidth: 1,
    height: 70,
    paddingTop: 8,
    paddingBottom: 8,
    shadowColor: theme.shadow.shadowColor,
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 },
    elevation: 12,
  }), [theme]);
  const sceneStyle = useMemo(() => ({
    backgroundColor: Platform.OS === "web" ? theme.colors.bg : "transparent",
  }), [theme]);

  return (
    <BrandedAppBackground>
    <Tabs
      detachInactiveScreens
      screenOptions={{
        headerShown: false,
        tabBarStyle: tabStyle,
        tabBarActiveTintColor: theme.colors.accent,
        tabBarInactiveTintColor: theme.colors.subtle,
        tabBarActiveBackgroundColor: theme.colors.brandGreenSoft,
        tabBarItemStyle: { borderRadius: 14, marginHorizontal: 3 },
        tabBarLabelStyle: { fontSize: 12, fontWeight: "700" },
        tabBarBadgeStyle: {
          minWidth: 18,
          height: 18,
          borderRadius: 9,
          fontSize: 10,
          fontWeight: "800",
          backgroundColor: theme.colors.accent,
          color: theme.colors.accentText,
        },
        sceneStyle,
      }}
    >
      <Tabs.Screen
        name="browse"
        options={{
          title: "Browse",
          tabBarIcon: ({ color, size, focused }) => (
            <BrandedTabIcon name="search" color={color} size={size} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="post"
        options={{
          title: "Post",
          tabBarIcon: ({ color, size, focused }) => (
            <BrandedTabIcon name="add-circle" color={color} size={size} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="my-jobs"
        options={{
          title: "My Jobs",
          tabBarIcon: ({ color, size, focused }) => (
            <BrandedTabIcon name="briefcase" color={color} size={size} focused={focused} />
          ),
          tabBarBadge: badgeValue(summary.myJobsBadge),
        }}
      />
      <Tabs.Screen
        name="messages/index"
        options={{
          title: "Messages",
          tabBarIcon: ({ color, size, focused }) => (
            <BrandedTabIcon name="chatbubbles" color={color} size={size} focused={focused} />
          ),
          tabBarBadge: badgeValue(summary.messagesBadge),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ color, size, focused }) => (
            <BrandedTabIcon name="person" color={color} size={size} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="index"
        options={{ href: null }}
      />
      <Tabs.Screen name="moderation" options={{ href: null }} />
      <Tabs.Screen
        name="messages/[id]"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="job/[id]"
        options={{
          href: null,
        }}
      />
    </Tabs>
    </BrandedAppBackground>
  );
}

export default function AppLayout() {
  const [checkingSession, setCheckingSession] = useState(true);
  const [signedIn, setSignedIn] = useState(false);
  const [summary, setSummary] = useState<ActivitySummary>(emptySummary);
  const summaryRequestIdRef = useRef(0);
  const summaryPollInFlightRef = useRef<Promise<void> | null>(null);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      summaryRequestIdRef.current++;
    };
  }, []);

  const refreshSummary = useCallback(async () => {
    if (!mountedRef.current) return;
    const requestId = ++summaryRequestIdRef.current;
    const isCurrentRequest = () => mountedRef.current && summaryRequestIdRef.current === requestId;
    if (!signedIn) {
      if (isCurrentRequest()) setSummary(emptySummary);
      return;
    }
    try {
      const data = await getActivitySummary();
      if (isCurrentRequest()) setSummary(data);
    } catch (error) {
      console.log("Could not load activity summary", error);
      if (isCurrentRequest()) setSummary(emptySummary);
    }
  }, [signedIn]);

  useEffect(() => {
    let active = true;

    supabase.auth.getSession()
      .then(({ data }) => {
        if (!active) return;
        setSignedIn(!!data.session);
        setCheckingSession(false);
      })
      .catch(() => {
        if (!active) return;
        setSignedIn(false);
        setCheckingSession(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setSignedIn(!!session);
      if (!session) setSummary(emptySummary);
      setCheckingSession(false);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    refreshSummary();
    return () => {
      summaryRequestIdRef.current++;
    };
  }, [refreshSummary]);

  useFocusEffect(
    useCallback(() => {
      refreshSummary();
      return () => {
        summaryRequestIdRef.current++;
      };
    }, [refreshSummary])
  );

  useEffect(() => {
    if (!signedIn) return;
    const timer = setInterval(() => {
      if (summaryPollInFlightRef.current) return;
      const poll = refreshSummary();
      summaryPollInFlightRef.current = poll;
      void poll.finally(() => {
        if (summaryPollInFlightRef.current === poll) summaryPollInFlightRef.current = null;
      });
    }, 20000);
    return () => {
      summaryRequestIdRef.current++;
      clearInterval(timer);
    };
  }, [refreshSummary, signedIn]);

  if (checkingSession) {
    return <LoadingState text="Checking sign in..." fullScreen />;
  }

  if (!signedIn) {
    return <Redirect href="/auth/sign-in" />;
  }

  return <AppTabs summary={summary} />;
}
