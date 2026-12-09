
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
const discordGuildId = process.env.DISCORD_GUILD_ID;

const API_BASE_URL =
    process.env.GUILDGPT_API_URL ?? "http://localhost:4000";

if (!token || !clientId || !discordGuildId) {
    throw new Error(
        "Missing DISCORD_TOKEN, DISCORD_CLIENT_ID, or DISCORD_GUILD_ID in .env",
    );
}

const config = {
    token,
    clientId,
    discordGuildId,
};

const commands = [
    new SlashCommandBuilder()
        .setName("ping")
        .setDescription("Check whether GuildGPT is responding."),

    new SlashCommandBuilder()
        .setName("ask")
        .setDescription("Ask a question about this server's uploaded documents.")
        .addStringOption((option) =>
            option
                .setName("question")
                .setDescription("What would you like to know?")
                .setRequired(true)
                .setMaxLength(2000),
        ),
].map((command) => command.toJSON());

const rest = new REST({ version: "10" }).setToken(token);

const client = new Client({
    intents: [GatewayIntentBits.Guilds],
});

interface AskApiResponse {
    answer: string;
    sources: {
        filename: string;
        chunkIndex: number;
        similarity: number;
    }[];
    error?: string;
}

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
        return;
    }

    if (interaction.commandName === "ask") {
        console.log("Discord interaction guild ID:", interaction.guildId);
        const question = interaction.options.getString("question", true);

        if (!interaction.guildId) {
            await interaction.reply({
                content: "This command can only be used inside a Discord server.",
                ephemeral: true,
            });
            return;
        }

        await interaction.deferReply({ ephemeral: true });

        try {
            const response = await fetch(
                `${API_BASE_URL}/discord-guilds/${interaction.guildId}/ask`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({ question }),
                    signal: AbortSignal.timeout(120_000),
                },
            );

            const data = (await response.json()) as AskApiResponse;

            if (!response.ok) {
                throw new Error(
                    data.error ?? `API request failed with status ${response.status}`,
                );
            }

            const sourceText =
                data.sources.length > 0
                    ? data.sources
                        .map(
                            (source) =>
                                `• ${source.filename} (chunk ${source.chunkIndex})`,
                        )
                        .join("\n")
                    : "No relevant document sources found.";

            const footer = `\n\n**Sources:**\n${sourceText}`;

            const maxAnswerLength = 2000 - footer.length - 1;

            const answer =
                data.answer.length > maxAnswerLength
                    ? `${data.answer.slice(0, maxAnswerLength - 3)}...`
                    : data.answer;

            await interaction.editReply({
                content: `${answer}${footer}`,
            });
        } catch (error) {
            console.error("Discord /ask failed:", error);

            const message =
                error instanceof Error
                    ? error.message
                    : "An unexpected error occurred.";

            await interaction.editReply({
                content: `Sorry, I couldn't process your question.\n\n\`${message.slice(0, 300)}\``,
            });
        }
    }
});

async function main() {
    await rest.put(
        Routes.applicationGuildCommands(
            config.clientId,
            config.discordGuildId,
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
