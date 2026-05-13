export const KOS_WELCOME_MENU_WITH_CPUS = `
\x1b[2J\x1b[H\x1b[?25lTerminal: type = XTERM, size = 80x24
________________________________________________________________________________
              Menu GUI   Other
              Pick Open Telnets  Vessel Name (CPU tagname)
              ---- ---- -------  --------------------------------
               [1]   no    0     Randy Viewer (CX-4181())
               [2]   no    2     Mun Lander (CORE())
--------------------------------------------------------------------------------
Choose a CPU to attach to by typing a selection number and pressing
return/enter. Or enter [Q] to quit terminal server.
>_\x1b[0m
`;

export const KOS_WELCOME_MENU_WITH_NONE = `
Terminal: type = XTERM, size = 80x24
________________________________________________________________________________
              Menu GUI   Other
              Pick Open Telnets  Vessel Name (CPU tagname)
              ---- ---- -------  --------------------------------
                                      <NONE>
`;

export const KOS_WELCOME_MENU_VT100_WITH_SPACING_VARIANTS = `
Terminal: type = VT100, size = 100x32
              Pick Open Telnets  Vessel Name (CPU tagname)
 [12] yes 10 Deep Space Relay (BOOT-CPU())
       [13]     no      1      Rescue Tug Alpha (MAIN())
`;
