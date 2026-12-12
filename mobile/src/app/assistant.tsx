import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowUp, Info, Sparkles } from "@/components/icons";
import { EmptyState, Notice, PressScale, Screen, Txt } from "@/components/ui";
import { errorMessage } from "@/lib/api/client";
import { assistantApi, type AssistantMessage } from "@/lib/api/assistant";
import { useApp } from "@/store/app";
import { fonts, radius, space, useTheme } from "@/theme";

const REMOVED: Record<string, string> = { recovery_phrase: "a recovery phrase", private_key: "a private key", one_time_code: "a one-time code", password: "a password" };

/** PAYZEN AI: questions go to the server, which talks to the AI provider. Nothing is generated on the phone. */
export default function Assistant() {
  const { c } = useTheme();
  const mode = useApp((s) => s.mode);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState("");
  const [share, setShare] = useState(false);
  const status = useQuery({ queryKey: ["live", "assistant-status"], queryFn: () => assistantApi.status(), enabled: mode === "live" });
  const ask = useMutation({
    mutationFn: (content: string) => assistantApi.ask({ conversationId, content, shareAccountData: share }),
    onSuccess: (r) => {
      setConversationId(r.conversationId);
      setMessages((m) => [...m, r.question, r.answer]);
      setInput("");
      void status.refetch();
    },
  });

  if (mode !== "live")
    return (
      <Screen title="PAYZEN AI">
        <EmptyState icon={<Sparkles size={28} color={c.textSecondary} />} title="Sign in to use PAYZEN AI" body="The assistant runs on the PAYZEN server with a hosted AI provider. It isn't part of the preview, so nothing here is simulated." />
      </Screen>
    );

  const unavailable = status.data && !status.data.available;
  const left = status.data ? Math.max(0, status.data.dailyLimit - status.data.usedToday) : null;
  const send = () => input.trim() && !ask.isPending && ask.mutate(input.trim());

  return (
    <Screen
      title="PAYZEN AI"
      footer={
        unavailable ? undefined : (
          <View style={{ gap: space.sm }}>
            {ask.error ? <Notice tone="danger">{errorMessage(ask.error, "The assistant isn't available right now.")}</Notice> : null}
            <View style={styles.composer}>
              <TextInput
                value={input}
                onChangeText={setInput}
                placeholder={left === 0 ? "Today's question limit is reached" : "Ask a question…"}
                placeholderTextColor={c.textTertiary}
                multiline
                maxLength={2000}
                editable={left !== 0}
                accessibilityLabel="Ask PAYZEN AI"
                style={[styles.input, { color: c.text, backgroundColor: c.surface, borderColor: c.border, fontFamily: fonts.regular }]}
              />
              <PressScale
                onPress={send}
                disabled={!input.trim() || left === 0 || ask.isPending}
                accessibilityRole="button"
                accessibilityLabel="Send question"
                accessibilityState={{ disabled: !input.trim() || left === 0 || ask.isPending, busy: ask.isPending }}
                style={[styles.send, { backgroundColor: c.accent, opacity: !input.trim() || left === 0 || ask.isPending ? 0.45 : 1 }]}
              >
                <ArrowUp size={20} color={c.onAccent} />
              </PressScale>
            </View>
            <PressScale onPress={() => setShare((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: share }} style={styles.share}>
              <View style={[styles.box, { borderColor: share ? c.accent : c.borderStrong, backgroundColor: share ? c.accent : "transparent" }]} />
              <Txt v="caption" c="textSecondary">
                Share my holdings summary with this question (no addresses or keys)
              </Txt>
            </PressScale>
          </View>
        )
      }
    >
      {unavailable ? (
        <EmptyState icon={<Info size={28} color={c.textSecondary} />} title="The assistant isn't set up" body="An administrator needs to connect an AI provider. PAYZEN doesn't show stand-in answers." />
      ) : messages.length === 0 ? (
        <View style={{ gap: space.md }}>
          <Txt v="title2">Ask about crypto or your account</Txt>
          <Txt v="small" c="textSecondary">
            It explains; it can&apos;t move funds or change settings, and it isn&apos;t financial advice. Never type a recovery phrase, key or code.
          </Txt>
          {left !== null ? (
            <Txt v="caption" c="textTertiary">
              {left} questions left today · history kept {status.data?.historyDays} days
            </Txt>
          ) : null}
        </View>
      ) : (
        <View style={{ gap: space.md }}>
          {messages.map((m) => (
            <View key={m.id} style={[styles.bubble, m.role === "user" ? { alignSelf: "flex-end", backgroundColor: c.accentSoft } : { alignSelf: "flex-start", backgroundColor: m.role === "notice" ? c.surfaceHigh : c.surfaceRaised }]}>
              <Txt v="body">{m.content}</Txt>
              {m.role === "user" && m.removed.length ? (
                <Txt v="caption" c="accent" style={{ marginTop: space.xs }}>
                  Removed {m.removed.map((r) => REMOVED[r] ?? r).join(", ")} before sending. Never share these.
                </Txt>
              ) : null}
              {m.role !== "user" ? (
                <Txt v="micro" c="textTertiary" style={{ marginTop: space.xs }}>
                  {m.role === "assistant" ? `AI ANSWER${m.model ? ` · ${m.model}` : ""}` : "PAYZEN"}
                </Txt>
              ) : null}
            </View>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  composer: { flexDirection: "row", alignItems: "flex-end", gap: space.sm },
  input: { flex: 1, minHeight: 48, maxHeight: 140, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.md, paddingVertical: space.sm, fontSize: 16 },
  send: { width: 48, height: 48, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  share: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingVertical: space.xs },
  box: { width: 18, height: 18, borderRadius: 5, borderWidth: 1.5 },
  bubble: { maxWidth: "88%", borderRadius: radius.lg, padding: space.md },
});
