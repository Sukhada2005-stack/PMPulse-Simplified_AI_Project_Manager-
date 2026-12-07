import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadFallbackRootEnv() {
    if (process.env.SMTP_URL || process.env.SMTP_USER || process.env.GMAIL_USER || process.env.MAIL_USER) {
        return;
    }
    const rootEnvPath = path.resolve(__dirname, '../../../.env');
    if (fs.existsSync(rootEnvPath)) {
        dotenv.config({ path: rootEnvPath, override: false });
    }
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function buildTransportConfig() {
    loadFallbackRootEnv();

    const smtpUrl = process.env.SMTP_URL?.trim();
    if (smtpUrl) {
        return { url: smtpUrl, from: process.env.SMTP_FROM || process.env.MAIL_FROM };
    }

    const user = (
        process.env.SMTP_USER ||
        process.env.GMAIL_USER ||
        process.env.MAIL_USER ||
        ''
    ).trim();
    const pass = (
        process.env.SMTP_PASS ||
        process.env.GMAIL_APP_PASSWORD ||
        process.env.GMAIL_PASS ||
        process.env.MAIL_PASS ||
        ''
    ).trim();

    if (!user || !pass) {
        return null;
    }

    const host = (process.env.SMTP_HOST || '').trim();
    const port = Number(process.env.SMTP_PORT || 587);
    const explicitSecure = process.env.SMTP_SECURE;
    const secure = explicitSecure !== undefined
        ? String(explicitSecure).toLowerCase() === 'true'
        : port === 465;

    const from = (
        process.env.SMTP_FROM ||
        process.env.MAIL_FROM ||
        `"PMPulse Administration Team" <${user}>`
    ).trim();

    if (!host) {
        return {
            options: {
                service: 'gmail',
                auth: { user, pass },
            },
            from,
        };
    }

    return {
        options: {
            host,
            port: Number.isFinite(port) && port > 0 ? port : 587,
            secure,
            auth: { user, pass },
        },
        from,
    };
}

export function buildPMCredentialsEmail({ fullName, workEmail, temporaryPassword, loginUrl }) {
    const subject = 'Action Required: Your PMPulse Project Manager Account Credentials';

    const text = [
        `Dear ${fullName},`,
        '',
        'Your Project Manager account has been created on PMPulse. To access your Project Manager dashboard, please log in immediately using the initial credentials provided below:',
        '',
        `1. Workplace Email ID: ${workEmail}`,
        `2. Temporary Password: ${temporaryPassword}`,
        '',
        `Login URL: ${loginUrl}`,
        '',
        'Security Note: Upon logging in with your temporary password for the first time, the system will automatically prompt you to create a new permanent password. Once updated, please sign in again using your new credentials to complete setup.',
        '',
        'Best regards,',
        'PMPulse Administration Team',
    ].join('\n');

    const safeLoginUrl = escapeHtml(loginUrl);
    const html = `
<div style="font-family: Arial, Helvetica, sans-serif; color: #1e293b; line-height: 1.6; max-width: 620px;">
  <p>Dear ${escapeHtml(fullName)},</p>
  <p>Your Project Manager account has been created on PMPulse. To access your Project Manager dashboard, please log in immediately using the initial credentials provided below:</p>
  <ol style="padding-left: 20px;">
    <li><strong>Workplace Email ID:</strong> ${escapeHtml(workEmail)}</li>
    <li><strong>Temporary Password:</strong> <code>${escapeHtml(temporaryPassword)}</code></li>
  </ol>
  <p><strong>Login URL:</strong> <a href="${safeLoginUrl}">${safeLoginUrl}</a></p>
  <p><strong>Security Note:</strong> Upon logging in with your temporary password for the first time, the system will automatically prompt you to create a new permanent password. Once updated, please sign in again using your new credentials to complete setup.</p>
  <p>Best regards,<br />PMPulse Administration Team</p>
</div>
`.trim();

    return { subject, text, html };
}

/**
 * Send initial credentials email to a newly provisioned Project Manager's personal GmailId.
 * Returns { sent: boolean, recipient, messageId?, reason? } without throwing so DB creation stays intact.
 */
export async function sendPMCredentialsEmail({ to, fullName, workEmail, temporaryPassword, loginUrl }) {
    const recipient = String(to || '').trim();
    if (!recipient) {
        return { sent: false, recipient: null, reason: 'No personal GmailId provided.' };
    }

    const transportConfig = buildTransportConfig();
    if (!transportConfig) {
        const reason = 'SMTP credentials are not configured on the server (set SMTP_USER/SMTP_PASS or GMAIL_USER/GMAIL_APP_PASSWORD in server/.env).';
        console.warn(`[Mailer] Skipping PM credentials email to ${recipient}: ${reason}`);
        return { sent: false, skipped: true, recipient, reason };
    }

    try {
        const transporter = transportConfig.url
            ? nodemailer.createTransport(transportConfig.url)
            : nodemailer.createTransport(transportConfig.options);

        const { subject, text, html } = buildPMCredentialsEmail({
            fullName,
            workEmail,
            temporaryPassword,
            loginUrl,
        });

        const info = await transporter.sendMail({
            from: transportConfig.from || process.env.SMTP_USER || process.env.GMAIL_USER,
            to: recipient,
            subject,
            text,
            html,
        });

        console.log(`[Mailer] PM credentials email sent to ${recipient} (messageId=${info.messageId})`);
        return {
            sent: true,
            recipient,
            messageId: info.messageId,
        };
    } catch (err) {
        console.error(`[Mailer] Failed to send PM credentials email to ${recipient}:`, err);
        return {
            sent: false,
            recipient,
            reason: err?.message || 'Failed to deliver email via SMTP.',
        };
    }
}
