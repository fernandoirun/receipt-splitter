# Servidor web estatico minimo en PowerShell puro.
# No necesita Node, ni Python, ni permisos de administrador.
# Usa TcpListener (no HttpListener) precisamente para poder escuchar en toda la red
# local sin pedir permisos de administrador, y asi poder abrir la app desde el movil.

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$raiz = Split-Path -Parent $MyInvocation.MyCommand.Definition

function Get-TipoMime {
    param([string]$ruta)
    switch ([System.IO.Path]::GetExtension($ruta).ToLowerInvariant()) {
        '.html'        { 'text/html; charset=utf-8'; break }
        '.js'          { 'application/javascript; charset=utf-8'; break }
        '.mjs'         { 'application/javascript; charset=utf-8'; break }
        '.css'         { 'text/css; charset=utf-8'; break }
        '.json'        { 'application/json; charset=utf-8'; break }
        '.webmanifest' { 'application/manifest+json; charset=utf-8'; break }
        '.md'          { 'text/markdown; charset=utf-8'; break }
        '.txt'         { 'text/plain; charset=utf-8'; break }
        '.svg'         { 'image/svg+xml'; break }
        '.png'         { 'image/png'; break }
        '.jpg'         { 'image/jpeg'; break }
        '.jpeg'        { 'image/jpeg'; break }
        '.webp'        { 'image/webp'; break }
        '.ico'         { 'image/x-icon'; break }
        '.wasm'        { 'application/wasm'; break }
        '.gz'          { 'application/gzip'; break }
        default        { 'application/octet-stream' }
    }
}

function Get-IPLocal {
    try {
        $s = New-Object System.Net.Sockets.UdpClient
        $s.Connect('8.8.8.8', 1)
        $ip = $s.Client.LocalEndPoint.Address.ToString()
        $s.Close()
        return $ip
    } catch {
        return '127.0.0.1'
    }
}

# --- Elegir puerto libre -------------------------------------------------
$puerto = 0
$oyente = $null
foreach ($p in 8080..8099) {
    try {
        $intento = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Any, $p)
        $intento.Start()
        $oyente = $intento
        $puerto = $p
        break
    } catch {
        # puerto ocupado, probamos el siguiente
    }
}

if ($null -eq $oyente) {
    Write-Host ''
    Write-Host '  No hay ningun puerto libre entre el 8080 y el 8099.' -ForegroundColor Red
    Write-Host '  Cierra otros programas que usen esos puertos y vuelve a intentarlo.'
    Write-Host ''
    Read-Host '  Pulsa INTRO para salir'
    exit 1
}

$ipLocal = Get-IPLocal
$urlPc    = "http://localhost:$puerto/"
$urlMovil = "http://${ipLocal}:$puerto/"

Write-Host ''
Write-Host '  ============================================================'
Write-Host '   App de gastos compartidos  -  servidor local en marcha' -ForegroundColor Cyan
Write-Host '  ============================================================'
Write-Host ''
Write-Host '   En este ordenador : ' -NoNewline; Write-Host $urlPc -ForegroundColor Green
Write-Host '   Desde el movil    : ' -NoNewline; Write-Host $urlMovil -ForegroundColor Green
Write-Host ''
Write-Host '   (el movil tiene que estar en la misma red wifi que el PC)' -ForegroundColor DarkGray
Write-Host '   Para parar el servidor: cierra esta ventana o pulsa Ctrl+C' -ForegroundColor DarkGray
Write-Host ''

# Abrir el navegador
try { Start-Process $urlPc } catch { }

# --- Bucle de atencion ---------------------------------------------------
$cabeceraFin = [System.Text.Encoding]::ASCII.GetBytes("`r`n`r`n")

try {
    while ($true) {
        $cliente = $oyente.AcceptTcpClient()
        try {
            $flujo = $cliente.GetStream()
            $flujo.ReadTimeout = 5000

            # Leer la peticion hasta la linea en blanco
            $buffer = New-Object byte[] 8192
            $acumulado = New-Object System.Text.StringBuilder
            $fin = $false
            while (-not $fin) {
                $leidos = $flujo.Read($buffer, 0, $buffer.Length)
                if ($leidos -le 0) { break }
                [void]$acumulado.Append([System.Text.Encoding]::ASCII.GetString($buffer, 0, $leidos))
                if ($acumulado.ToString().Contains("`r`n`r`n")) { $fin = $true }
                if ($acumulado.Length -gt 65536) { break }
            }

            $peticion = $acumulado.ToString()
            if ([string]::IsNullOrWhiteSpace($peticion)) { $cliente.Close(); continue }

            $primeraLinea = ($peticion -split "`r`n")[0]
            $partes = $primeraLinea -split ' '
            if ($partes.Count -lt 2) { $cliente.Close(); continue }

            $metodo = $partes[0]
            $rutaCruda = $partes[1]

            # Quitar query string y ancla, y decodificar %XX
            $rutaCruda = ($rutaCruda -split '\?')[0]
            $rutaCruda = ($rutaCruda -split '#')[0]
            $rutaRel = [System.Uri]::UnescapeDataString($rutaCruda)
            if ($rutaRel -eq '/' -or $rutaRel -eq '') { $rutaRel = '/index.html' }
            $rutaRel = $rutaRel.TrimStart('/').Replace('/', [System.IO.Path]::DirectorySeparatorChar)

            $rutaFisica = Join-Path $raiz $rutaRel

            # Proteccion contra salir de la carpeta del proyecto
            $rutaCompleta = $null
            try { $rutaCompleta = [System.IO.Path]::GetFullPath($rutaFisica) } catch { }
            $raizCompleta = [System.IO.Path]::GetFullPath($raiz)

            $cuerpo = $null
            $estado = '200 OK'
            $tipo = 'text/html; charset=utf-8'

            if ($null -eq $rutaCompleta -or -not $rutaCompleta.StartsWith($raizCompleta, [System.StringComparison]::OrdinalIgnoreCase)) {
                $estado = '403 Forbidden'
                $cuerpo = [System.Text.Encoding]::UTF8.GetBytes('403 - Fuera de la carpeta del proyecto')
                $tipo = 'text/plain; charset=utf-8'
            }
            elseif (Test-Path -LiteralPath $rutaCompleta -PathType Leaf) {
                $cuerpo = [System.IO.File]::ReadAllBytes($rutaCompleta)
                $tipo = Get-TipoMime $rutaCompleta
            }
            else {
                $estado = '404 Not Found'
                $cuerpo = [System.Text.Encoding]::UTF8.GetBytes("404 - No se encuentra: $rutaRel")
                $tipo = 'text/plain; charset=utf-8'
            }

            $cabecera = "HTTP/1.1 $estado`r`n" +
                        "Content-Type: $tipo`r`n" +
                        "Content-Length: $($cuerpo.Length)`r`n" +
                        "Cache-Control: no-cache`r`n" +
                        "Access-Control-Allow-Origin: *`r`n" +
                        "Connection: close`r`n`r`n"

            $bytesCabecera = [System.Text.Encoding]::ASCII.GetBytes($cabecera)
            $flujo.Write($bytesCabecera, 0, $bytesCabecera.Length)
            if ($metodo -ne 'HEAD' -and $cuerpo.Length -gt 0) {
                $flujo.Write($cuerpo, 0, $cuerpo.Length)
            }
            $flujo.Flush()
        }
        catch {
            # Una peticion fallida no debe tumbar el servidor
        }
        finally {
            try { $cliente.Close() } catch { }
        }
    }
}
finally {
    try { $oyente.Stop() } catch { }
    Write-Host ''
    Write-Host '  Servidor detenido.' -ForegroundColor Yellow
}
