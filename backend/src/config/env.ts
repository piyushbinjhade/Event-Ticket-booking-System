const defaultPort = 3000;

export class EnvironmentConfigurationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "EnvironmentConfigurationError";
  }
}

function getPort(value: string | undefined): number {
  if (value === undefined) {
    return defaultPort;
  }

  if (!/^\d+$/.test(value)) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  const port = Number(value);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  return port;
}

export const env = {
  port: getPort(process.env.PORT),
  get jwtSecret(): string {
    const secret = process.env.JWT_SECRET;

    if (!secret || secret.length < 32) {
      throw new EnvironmentConfigurationError(
        "JWT_SECRET_INVALID",
        "JWT_SECRET must be configured with at least 32 characters.",
      );
    }

    return secret;
  },
};
