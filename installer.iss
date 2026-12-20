; LosslessCut custom installer (Inno Setup 6)
#define MyAppName "LosslessCut"
#define MyAppVersion "3.70.29"
#define MyAppExeName "LosslessCut.exe"

[Setup]
AppId={{a1cc90a5-6fca-498f-895d-cf5e8897bbaa}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher=LosslessCut project
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
UninstallDisplayName={#MyAppName} {#MyAppVersion}
UninstallDisplayIcon={app}\{#MyAppExeName}
SetupIconFile=icon-build\app.ico
OutputDir=installer
OutputBaseFilename=LosslessCut-Setup-3.70.29
Compression=lzma2/max
SolidCompression=no
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes

[Languages]
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
Name: "quicklaunchicon"; Description: "{cm:CreateQuickLaunchIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "dist\win-unpacked\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\Uninstall {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon
Name: "{userappdata}\Microsoft\Internet Explorer\Quick Launch\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: quicklaunchicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent
; Auto-run the freshly installed app after a silent install (the updater's flow).
; runasoriginaluser keeps the app non-elevated even though Setup runs elevated.
Filename: "{app}\{#MyAppExeName}"; Flags: nowait runasoriginaluser; Check: ShouldAutoLaunchAfterInstall

[Code]
function ShouldAutoLaunchAfterInstall: Boolean;
begin
  Result := WizardSilent;
end;

// A running instance (or a leftover background process, e.g. the crashpad handler of a killed
// session) keeps LosslessCut.exe open, so replacing it fails with "DeleteFile: error code 5
// (access denied)" and the whole install rolls back. This also happens when the in-app updater
// of an older version starts setup before the app has fully exited. Kill any instances first.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  Result := '';
  Exec(ExpandConstant('{cmd}'), '/C taskkill /F /T /IM LosslessCut.exe 2>nul', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec(ExpandConstant('{cmd}'), '/C ping -n 2 127.0.0.1 > nul', '', SW_HIDE, ewWaitUntilTerminated, ResultCode); // ~1s for Windows to release the file handles
end;
