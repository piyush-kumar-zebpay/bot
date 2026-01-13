import { App } from '@slack/bolt';
import { createRequire } from 'module';
import { appendFileSync } from 'fs';
import { handleMessage } from './handlers/messageHandler.js';
import { handleSlashCommand } from './handlers/slashCommandHandler.js';

const require = createRequire(import.meta.url);
const config = require('./config.json');

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const GITHUB_WORKFLOW_URL = process.env.GITHUB_WORKFLOW_URL;

if (!GITHUB_TOKEN || !GITHUB_WORKFLOW_URL) {
    console.error('❌ Missing GITHUB_TOKEN or GITHUB_WORKFLOW_URL in environment variables');
    process.exit(1);
}

const app = new App({
    token: process.env.SLACK_BOT_TOKEN,
    appToken: process.env.SLACK_APP_TOKEN,
    socketMode: true,
});

// Access the underlying client for raw events if needed
// app.receiver.client.on('slack_event', ...)

// Parse workflow form message
function parseWorkflowMessage(text) {
    console.log('>>> Raw message text:');
    console.log(text);
    console.log('>>> ---');

    const lines = text.split('\n').map(l => l.trim()).filter(l => l);
    console.log('>>> Parsed lines:', lines);

    const data = {};

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].toUpperCase();
        const nextLine = lines[i + 1] || '';

        if (line === 'BRANCH' || line.includes('BRANCH')) {
            data.branch = nextLine;
            console.log(`>>> Found BRANCH: ${nextLine}`);
        } else if (line === 'BUILD' || line.includes('BUILD')) {
            data.build = nextLine;
            console.log(`>>> Found BUILD: ${nextLine}`);
        } else if (line === 'DESCRIPTION' || line.includes('DESCRIPTION')) {
            data.description = nextLine;
            console.log(`>>> Found DESCRIPTION: ${nextLine}`);
        } else if (line === 'ENV' || line.includes('ENV')) {
            data.env = nextLine;
            console.log(`>>> Found ENV: ${nextLine}`);
        } else if (line === 'TESTER GROUPS' || line.includes('TESTER')) {
            data.testerGroups = nextLine;
            console.log(`>>> Found TESTER GROUPS: ${nextLine}`);
        }
    }

    return data;
}

// Trigger GitHub Action
async function triggerGitHubAction(data, channel) {
    const body = {
        ref: data.branch || 'master',
        inputs: {
            flavor: data.env || 'Stage',
            build_type: data.build || 'Debug',
            release_description: data.description || 'Triggered via Slack',
            tester_groups: data.testerGroups || 'qa'
        }
    };

    console.log('>>> Triggering GitHub Action with:', JSON.stringify(body, null, 2));

    try {
        const response = await fetch(GITHUB_WORKFLOW_URL, {
            method: 'POST',
            headers: {
                'Accept': 'application/vnd.github+json',
                'Authorization': `Bearer ${GITHUB_TOKEN}`,
                'X-GitHub-Api-Version': '2022-11-28',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(body)
        });

        if (response.ok || response.status === 204) {
            console.log('✅ GitHub Action triggered successfully!');

            // Send reply to channel
            if (channel) {
                try {
                    await app.client.chat.postMessage({
                        channel: channel,
                        text: "Received! Wait for 10-15 min, build is on the way 🚀"
                    });
                } catch (error) {
                    console.error('Failed to send reply:', error);
                }
            }

            return true;
        } else {
            const error = await response.text();
            console.error('❌ GitHub Action failed:', response.status, error);
            return false;
        }
    } catch (error) {
        console.error('❌ Error triggering GitHub Action:', error.message);
        return false;
    }
}

// Track processed message IDs to prevent duplicates
const processedMessages = new Set();

// Log ALL events (middleware)
app.use(async ({ event, message, body, next }) => {
    const timestamp = new Date().toISOString();

    if (message) {
        const logLine = `[${timestamp}] Channel: ${message.channel} | User: ${message.user || 'bot'} | Subtype: ${message.subtype || 'normal'} | Text: ${message.text || '[no text]'}`;
        console.log(logLine);

        // Handle bot messages with workflow data
        if (message.subtype === 'bot_message' && message.text) {
            // Deduplicate based on message ID (ts)
            if (processedMessages.has(message.ts)) {
                return; // Skip if already processed
            }
            processedMessages.add(message.ts);

            // Clean up old IDs periodically (keep set size manageable)
            if (processedMessages.size > 1000) {
                const iterator = processedMessages.values();
                for (let i = 0; i < 500; i++) processedMessages.delete(iterator.next().value);
            }

            const text = message.text;

            // Check if it's a workflow form message
            if (text.includes('Branch') && text.includes('BUILD') && text.includes('ENV')) {
                appendFileSync('bot_messages.log', `${timestamp} | ${text}\n`);
                console.log('>>> Workflow form detected, parsing...');

                const data = parseWorkflowMessage(text);
                console.log('>>> Parsed data:', data);

                await triggerGitHubAction(data, message.channel);
            }
        }
    } else if (event) {
        console.log(`[${timestamp}] EVENT | Type: ${event.type}`);
    }

    await next();
});

// Handle messages (respond to patterns)
app.message(async ({ message, say }) => {
    if (message.bot_id) return;
    const result = handleMessage(message, config);
    if (result.matched) await say(result.response);
});

// Handle app mentions
app.event('app_mention', async ({ event, say }) => {
    const result = handleMessage(event, config);
    if (result.matched) {
        await say(result.response);
    } else {
        await say(`Received: "${event.text}"`);
    }
});

// Handle slash commands
app.command('/hi', async ({ command, ack, respond }) => {
    await handleSlashCommand(command, ack, respond, config);
});

(async () => {
    await app.start();
    console.log('⚡ Bot is running!');
    console.log('📁 Bot messages saved to bot_messages.log');
    console.log('🚀 Workflow forms will trigger GitHub Actions');
})();
