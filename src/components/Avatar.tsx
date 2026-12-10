import { Text } from "@/components/AppText";
import { getSignedUrl } from "@/services/dashboard";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Image, View } from "react-native";

// The user's photo from lms (users.profile), or their initials when there is none.
export function Avatar({ photoKey, name, size = 56 }: { photoKey?: string | null; name?: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const url = useQuery({
    queryKey: ["signed-url", photoKey],
    queryFn: () => getSignedUrl(photoKey!),
    enabled: !!photoKey,
    staleTime: 50 * 60 * 1000, // signed for an hour
  });
  const initials = (name ?? "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  const style = { width: size, height: size, borderRadius: size / 2 };
  if (url.data && !failed) {
    return <Image source={{ uri: url.data }} style={style} onError={() => setFailed(true)} accessibilityLabel={name ?? "Profile photo"} />;
  }
  return (
    <View style={style} className="bg-brand-50 items-center justify-center">
      <Text className="text-brand-700 font-bold" style={{ fontSize: size * 0.38 }}>
        {initials || "?"}
      </Text>
    </View>
  );
}
