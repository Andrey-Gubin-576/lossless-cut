; LosslessCut custom installer (Inno Setup 6)
#define MyAppName "LosslessCut"
#define MyAppVersion "3.70.39"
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
OutputBaseFilename=LosslessCut-Setup-3.70.39
Compression=lzma2/max
SolidCompression=no
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=no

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

// A running instance (or a stuck image section left by a force-killed one) keeps LosslessCut.exe
// undeletable: the file replace fails with "DeleteFile: error code 5 (access denied)" and the
// whole install rolls back. Windows allows RENAMING a running exe, so instead of deleting the old
// exe we rename it out of the way and install a fresh copy; the renamed leftovers are deleted on
// the next install.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
  AppDir, ExePath, Stamped, Renamed: String;
begin
  Result := '';
  AppDir := ExpandConstant('{app}');
  ExePath := AppDir + '\LosslessCut.exe';

  // delete leftovers of previous installs (they are never running)
  Exec(ExpandConstant('{cmd}'), '/C del /f /q "' + AppDir + '\LosslessCut.exe.old-*" 2>nul', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);

  // force-close any instances (incl. zombies with hidden dialogs)
  Exec(ExpandConstant('{cmd}'), '/C taskkill /F /T /IM LosslessCut.exe 2>nul', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec(ExpandConstant('{cmd}'), '/C ping -n 2 127.0.0.1 > nul', '', SW_HIDE, ewWaitUntilTerminated, ResultCode); // ~1s for Windows to release the handles

  // move the old exe out of the way instead of replacing (deleting) it
  if FileExists(ExePath) then begin
    Stamped := GetDateTimeString('yyyymmddhhnnss', #0, #0);
    Renamed := AppDir + '\LosslessCut.exe.old-' + Stamped;
    if not RenameFile(ExePath, Renamed) then begin
      // give Windows ~2s to release handles and retry once
      Exec(ExpandConstant('{cmd}'), '/C ping -n 3 127.0.0.1 > nul', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
      if not RenameFile(ExePath, Renamed) then
        Result := 'Не удалось освободить файл LosslessCut.exe: он занят другим процессом. Закройте все копии LosslessCut, ПЕРЕЗАГРУЗИТЕ компьютер и запустите установщик снова.';
    end;
  end;
end;
