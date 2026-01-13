export function handleMessage(message, config) {
    const text = message.text || '';

    // Log ALL messages
    console.log(`[${new Date().toLocaleTimeString()}] Channel: ${message.channel} | User: ${message.user} | Text: ${text}`);

    // Highlight workflow form messages
    if (text.includes('Branch') && text.includes('BUILD') && text.includes('ENV')) {
        console.log('>>> WORKFLOW FORM DETECTED <<<');
    }

    for (const [, msgConfig] of Object.entries(config.messages)) {
        if (!msgConfig.enabled) continue;
        if (new RegExp(msgConfig.pattern, 'i').test(text.toLowerCase())) {
            return { matched: true, response: msgConfig.response };
        }
    }

    return { matched: false };
}
