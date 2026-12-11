import { Text } from "@/components/AppText";
import { Banner } from "@/components/FormFields";
import { BigButton } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { api, getErrorMessage } from "@/services/api";
import { getToken } from "@/services/auth-storage";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";

// Opens an lms web page (under /mobile/) inside the app, signed in with the app's session:
// the staff user goes in localStorage 'acuser', where the web keeps it. Used where the app
// runs the web's own code (face verification, CI investigation) so the results match the web.
// publicPage: a page the client fills in (Public LAF). It opens without the staff sign-in,
// and any staff sign-in left from another page is cleared first.
export function LmsWebView({
  path,
  onMessage,
  publicPage = false,
}: {
  path: string;
  onMessage?: (msg: any) => void;
  publicPage?: boolean;
}) {
  const { user } = useAuth();
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const webBase = useMemo(() => String(api.defaults.baseURL ?? "").replace(/\/api\/?$/, ""), []);

  const open = async () => {
    if (publicPage) {
      setToken("public");
      return;
    }
    try {
      // Any signed-in call renews an expired token first.
      await api.get("/v2/settings/current-date");
      const t = await getToken();
      if (!t) throw new Error("Please sign in again.");
      setToken(t);
    } catch (e) {
      setError(getErrorMessage(e));
    }
  };
  useEffect(() => {
    // Load once on open; state is set after the network answers, not during render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void open();
  }, []);

  const inject = useMemo(() => {
    if (publicPage) return "try { localStorage.removeItem('acuser'); } catch (e) {} true;";
    if (!token || !user) return "";
    const acuser = JSON.stringify({ ...user, token });
    return `try { localStorage.setItem('acuser', ${JSON.stringify(acuser)}); } catch (e) {} true;`;
  }, [token, user, publicPage]);

  function handle(e: WebViewMessageEvent) {
    let msg: any = null;
    try {
      msg = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (msg?.type === "error") setError(msg.message);
    onMessage?.(msg);
  }

  if (error) {
    return (
      <View className="flex-1 bg-gray-50 p-4">
        <Banner tone="danger" title="Could not open the page" text={error} />
        <BigButton label="Try again" icon="refresh" onPress={() => {
            setError(null);
            void open();
          }} />
      </View>
    );
  }
  if (!token) {
    return (
      <View className="flex-1 items-center justify-center bg-gray-50">
        <ActivityIndicator color="#0f6fde" size="large" />
      </View>
    );
  }
  return (
    <WebView
      source={{ uri: `${webBase}${path}` }}
      injectedJavaScriptBeforeContentLoaded={inject}
      onMessage={handle}
      // Camera for photos and face verification.
      mediaCapturePermissionGrantType="grant"
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      javaScriptEnabled
      domStorageEnabled
      startInLoadingState
      originWhitelist={[webBase]}
      onShouldStartLoadWithRequest={(r) => {
        // A lost session sends the web to /logout or /login: stop and say so instead.
        if (/\/(logout|login)(\?|$)/.test(r.url)) {
          setError("Your session ended. Please go back and try again.");
          return false;
        }
        return r.url.startsWith(webBase);
      }}
      renderLoading={() => (
        <View className="absolute inset-0 items-center justify-center bg-white">
          <ActivityIndicator color="#0f6fde" size="large" />
          <Text className="text-gray-600 text-base mt-3">Opening…</Text>
        </View>
      )}
    />
  );
}
