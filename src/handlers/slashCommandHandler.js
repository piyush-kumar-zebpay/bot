export async function handleSlashCommand(command, ack, respond, config) {
    await ack();

    const cmdConfig = config.commands[command.command];

    if (cmdConfig?.enabled) {
        await respond({ text: cmdConfig.response, response_type: 'in_channel' });
        return true;
    }

    await respond({ text: `Unknown command: ${command.command}`, response_type: 'ephemeral' });
    return false;
}
