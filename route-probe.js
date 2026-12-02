import { getStreamingReply } from '../../../openai.js';
import EventSourceStream from '../../../sse-stream.js';

const timeoutMs = 18000;
const probePrompt = 'Reply with OK.';

function responseProblem(status, payload) {
    const error = payload?.error;
    if (!error && !payload?.quota_error && status < 400) return '';
    const code = String(error?.code ?? error?.type ?? '');
    const message = String(error?.message ?? (typeof error === 'string' ? error : ''));
    const detail = code + ' ' + message;
    if (Number(payload?.status) >= 400) status = Number(payload.status);
    if (payload?.quota_error || /insufficient.quota|insufficient.balance/i.test(detail)) return '额度不足';
    if (status === 401 || status === 403 || /unauthori[sz]ed|forbidden|invalid.api.key|permission.denied/i.test(detail)) return '鉴权失败';
    if (status === 429 || /too many requests|rate.limit/i.test(detail)) return '来源限流';
    if (/model.not.found|model.*(?:not supported|does not exist|not available)/i.test(detail)) return '模型不可用';
    if (status >= 500) return '来源服务异常';
    return status >= 400 ? `请求失败（HTTP ${status}）` : '来源拒绝了测试请求';
}

/**
 * Send a short standalone request with the chosen route. It never changes the active connection.
 * For a stream, success means the first non-whitespace body text arrived.
 */
export async function probeRoute(route, signal) {
    const context = SillyTavern.getContext();
    const controller = new AbortController();
    const cancel = () => controller.abort(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, timeoutMs);
    const started = performance.now();
    try {
        signal.throwIfAborted();
        const request = context.ChatCompletionService.createRequestData({
            ...route,
            stream: true,
            max_tokens: 48,
            messages: [{ role: 'user', content: probePrompt }],
        });
        const reply = await fetch('/api/backends/chat-completions/generate', {
            method: 'POST',
            headers: context.getRequestHeaders(),
            body: JSON.stringify(request),
            cache: 'no-store',
            signal: controller.signal,
        });
        if (!reply.ok || /\bjson\b/i.test(reply.headers.get('content-type') ?? '')) {
            const payload = await reply.json().catch(() => undefined);
            signal.throwIfAborted();
            if (timedOut) return { status: '测试超时' };
            const error = responseProblem(reply.status, payload);
            if (error) return { status: error };
            const text = payload && context.extractMessageFromData(payload, 'openai');
            return typeof text === 'string' && text.trim()
                ? { status: '收到正文', elapsed: performance.now() - started, streamed: false }
                : { status: '空回复' };
        }
        if (!reply.body) return { status: '空回复' };
        const state = { reasoning: '', images: [], signature: '', toolSignatures: {} };
        const reader = reply.body.pipeThrough(new EventSourceStream()).getReader();
        try {
            while (true) {
                const { value, done } = await reader.read();
                if (done || value.data === '[DONE]') break;
                let payload;
                try { payload = JSON.parse(value.data); } catch { continue; }
                if (!payload) continue;
                const error = responseProblem(reply.status, payload);
                if (error) return { status: error };
                const text = getStreamingReply(payload, state, {
                    chatCompletionSource: route.chat_completion_source,
                    overrideShowThoughts: true,
                });
                if (typeof text === 'string' && text.trim()) {
                    return { status: '收到正文', elapsed: performance.now() - started, streamed: true };
                }
            }
            return { status: state.reasoning ? '只有推理，暂无正文' : '未收到正文' };
        } finally {
            controller.abort();
            reader.releaseLock();
        }
    } catch (error) {
        if (signal.aborted) throw error;
        return { status: timedOut ? '测试超时' : '连接失败' };
    } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
    }
}
