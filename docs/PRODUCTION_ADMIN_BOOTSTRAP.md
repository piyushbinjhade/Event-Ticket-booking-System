# One-time production admin bootstrap

Use this procedure from a trusted local PowerShell terminal after production migrations have been applied. It connects directly to the Render PostgreSQL **External Database URL**. The script accepts only a PostgreSQL URL whose hostname ends in `.render.com`, rejects `localhost` and `event_ticket_booking_test`, and requires an explicit confirmation. It refuses to modify an account whose normalized email already exists.

The bootstrap is a one-time operational script, not an HTTP endpoint. Public registration continues to create `USER` accounts only. Do not put the URL or credentials in a command, source file, `.env`, or shell history.

From the repository root, run:

```powershell
Set-Location "C:\Event Ticket Booking System\backend"

function Set-ProcessSecretFromPrompt {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][string]$Prompt
    )

    $secureValue = Read-Host -Prompt $Prompt -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureValue)
    try {
        $plainValue = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
        [Environment]::SetEnvironmentVariable($Name, $plainValue, "Process")
    }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
        $secureValue.Dispose()
    }
}

$env:NODE_ENV = "production"
$env:PRODUCTION_ADMIN_BOOTSTRAP_CONFIRM = "I_CONFIRM_PRODUCTION_ADMIN_BOOTSTRAP"

try {
    Set-ProcessSecretFromPrompt -Name "DATABASE_URL" -Prompt "Paste the Render External Database URL"
    Set-ProcessSecretFromPrompt -Name "PRODUCTION_ADMIN_EMAIL" -Prompt "New production admin email"
    Set-ProcessSecretFromPrompt -Name "PRODUCTION_ADMIN_PASSWORD" -Prompt "New production admin password"
    npm.cmd run bootstrap:admin:production
}
finally {
    Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
    Remove-Item Env:PRODUCTION_ADMIN_EMAIL -ErrorAction SilentlyContinue
    Remove-Item Env:PRODUCTION_ADMIN_PASSWORD -ErrorAction SilentlyContinue
    Remove-Item Env:PRODUCTION_ADMIN_BOOTSTRAP_CONFIRM -ErrorAction SilentlyContinue
    Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue
}
```

Use the Render dashboard's **External Database URL**, not an internal URL or a local/test URL. The script requires `NODE_ENV=production`, the exact confirmation value above, a valid email, and a password of at least eight characters. It hashes the password with bcrypt work factor 12. It prints only a success message or a generic failure message; it never prints the URL, credentials, or hash.

After a successful run, the same email cannot be bootstrapped again: the script stops without changing the existing account. Clear the process environment in the `finally` block even if execution fails.
