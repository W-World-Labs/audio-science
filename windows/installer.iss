[Setup]
AppId=com.myfastools.audio.windows
AppName=Audio Science
AppVersion={#Version}
AppPublisher=W-World-Labs
DefaultDirName={localappdata}\Programs\Audio Science
PrivilegesRequired=lowest
UninstallDisplayName=Audio Science
OutputDir=..\out
OutputBaseFilename=AudioScience-Windows-Setup
LicenseFile=..\LICENSE
[Files]
Source: "..\LICENSE"; DestDir: "{app}"
[Icons]
Name: "{userprograms}\Audio Science"; Filename: "{code:EdgePath}"; Parameters: "--app=https://audio.myfastools.com/"
[Code]
function EdgePath(Param: String): String;
begin
  Result := ExpandConstant('{commonpf32}\Microsoft\Edge\Application\msedge.exe');
  if not FileExists(Result) then
    Result := ExpandConstant('{localappdata}\Microsoft\Edge\Application\msedge.exe');
  if IsWin64 and not FileExists(Result) then
    Result := ExpandConstant('{commonpf64}\Microsoft\Edge\Application\msedge.exe');
end;

function InitializeSetup(): Boolean;
begin
  Result := FileExists(EdgePath(''));
  if not Result then MsgBox('Install Microsoft Edge before installing Audio Science.', mbError, MB_OK);
end;
