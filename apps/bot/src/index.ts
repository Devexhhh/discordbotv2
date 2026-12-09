
import dotenv from "dotenv";
import { resolve } from "node:path";
import {
    Client,
    Events,
    GatewayIntentBits,
    REST,
    Routes,
    SlashCommandBuilder,
} from "discord.js";

dotenv.config({
    path: resolve(process.cwd(), "../../.env"),
});


const token = process.env.DISCORD_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;
const guildId = process.env.DISCORD_GUILD_ID;

if (!token || !clientId || !guildId) {
    throw new Error(
        "Missing DISCORD_TOKEN, DISCORD_CLIENT_ID, or DISCORD_GUILD_ID in .env",
    );
}

const config = {
    token,
    clientId,
    guildId,
};

const commands = [
    new SlashCommandBuilder()
        .setName("ping")
        .setDescription("Check whether GuildGPT is responding."),
].map((command) => command.toJSON());

const rest = new REST({ version: "10" }).setToken(token);

const client = new Client({
    intents: [GatewayIntentBits.Guilds],
});

client.once(Events.ClientReady, (readyClient) => {
    console.log(`GuildGPT logged in as ${readyClient.user.tag}`);
});

client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;

    if (interaction.commandName === "ping") {
        await interaction.reply({
            content: "Pong! GuildGPT is online.",
            ephemeral: true,
        });
    }
});


async function main() {
    await rest.put(
        Routes.applicationGuildCommands(
            config.clientId,
            config.guildId,
        ),
        { body: commands },
    );
    console.log("Guild slash commands registered.");

    await client.login(config.token);
}

main().catch((error: unknown) => {
    console.error("Failed to start GuildGPT:", error);
    process.exitCode = 1;
});
