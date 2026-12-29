# White Isle Drive fixed-distance comparison

Main 09d8b7e and codex/sharp-turns 2e8a2f8. Each row shows steering at 45, 38, 32, 27, 22, 18, 14 and 10 metres in that order. The supplied measuring tool counts a hit when speed drops by over 2.5 m/s in one step. A hit can still end in a successful turn.

- **o** reached the target road without a hit
- **h** reached the target road with a hit
- **.** missed the road without a hit
- **X** missed the road with a hit

The last column includes every distance with a lost success or an additional hit compared with main, even if the same exit improved in total. Totals include runs with damage carried between attempts as in the supplied tool. Main was measured with the same callback using touch emulation, the branch with the desktop Playwright project. Traffic was disabled by the callback in both.

## gtr-L-sharp

gtr L sharp made 75/96 hits 10 off 181.9s on main. The branch made 85/96 hits 4 off 87.9s. After the eight results the tool prints the lowest successful speed in km/h and total off-road seconds in parentheses.

| Junction / angle | Main | Branch | Lost success or new hit at (m) |
|---|---|---|---|
| 0/-75 | `XXoooooo33(16.8)` | `oooooooo34(1.7)` | — |
| 0/107 | `ooooo...43(20.9)` | `ooooo...44(20.2)` | — |
| 1/115 | `oooooo..42(15.6)` | `ooooo...34(20.5)` | 18 |
| 1/-67 | `oooooooo43(18.4)` | `oooooooo42(0.0)` | — |
| 5/48 | `XXXooooo43(26.7)` | `oooooooo43(0.0)` | — |
| 5/-132 | `ooooo...37(11.9)` | `ooooo...27(20.9)` | — |
| 7/-46 | `...ooooo35(11.8)` | `ooohoooo11(2.2)` | 27 |
| 7/137 | `oXoooooo30(15.9)` | `ooooooo.32(8.8)` | 10 |
| 8/107 | `hooooooo40(2.7)` | `oooooXhh2(7.2)` | 18, 14, 10 |
| 8/-75 | `oooooooo43(11.0)` | `oooooooo43(0.0)` | — |
| 9/-110 | `Xooooooo41(9.1)` | `oooooooo33(6.3)` | — |
| 9/69 | `.XXooooo43(20.9)` | `oooooooo43(0.0)` | — |

## gtr-L-right

gtr L right made 108/128 hits 33 off 219.3s on main. The branch made 121/128 hits 13 off 127.7s. After the eight results the tool prints the lowest successful speed in km/h and total off-road seconds in parentheses.

| Junction / angle | Main | Branch | Lost success or new hit at (m) |
|---|---|---|---|
| 2/92 | `oooooooo32(12.1)` | `ooooooo.36(10.1)` | 10 |
| 2/-91 | `Xooooooo33(11.4)` | `oooooooo28(5.0)` | — |
| 3/91 | `XooooohX2(14.4)` | `ooooohXX0(11.1)` | 18, 14 |
| 3/-91 | `ooooooho1(8.3)` | `oooooXoo43(12.2)` | 18 |
| 4/90 | `oooooooo34(3.1)` | `oooooooo32(4.5)` | — |
| 4/-90 | `XXXooooo30(25.8)` | `oooooooo29(19.1)` | — |
| 6/89 | `Xooooooo43(9.7)` | `oooooooo41(0.0)` | — |
| 6/-90 | `Xooooooo43(9.1)` | `oooooooo43(0.5)` | — |
| 16/90 | `hXhooooo2(17.7)` | `oooooooo28(6.8)` | — |
| 16/-90 | `XXoooooo30(17.5)` | `oooooooo28(5.8)` | — |
| 17/90 | `hhhooooo14(9.3)` | `ooooohoo17(6.9)` | 18 |
| 17/-90 | `XXoooooo28(17.7)` | `oooooooo28(5.9)` | — |
| 20/-90 | `XXoooooX40(21.1)` | `oooooohX6(9.4)` | 14 |
| 20/90 | `hhhooooX14(12.1)` | `oooooohX4(10.6)` | 14 |
| 21/-90 | `XXoooooo28(18.1)` | `ooooohho2(9.8)` | 18, 14 |
| 21/90 | `hhhooooX14(11.9)` | `oooooohX8(10.0)` | 14 |

## gtr-R-sharp

gtr R sharp made 78/96 hits 13 off 169.0s on main. The branch made 87/96 hits 4 off 80.3s. After the eight results the tool prints the lowest successful speed in km/h and total off-road seconds in parentheses.

| Junction / angle | Main | Branch | Lost success or new hit at (m) |
|---|---|---|---|
| 0/-75 | `XXoooooo31(18.3)` | `oooooooo30(1.4)` | — |
| 0/107 | `ooooooo.29(12.1)` | `oooooo.o27(12.4)` | 14 |
| 1/115 | `hooooXo.31(11.9)` | `ooooXo..34(19.6)` | 22, 14 |
| 1/-67 | `.Xoooooo43(24.2)` | `oooooooo41(0.0)` | — |
| 5/48 | `ooXXoooo36(14.1)` | `oooooooo43(0.0)` | — |
| 5/-132 | `hooo....18(19.3)` | `oooo...X27(31.4)` | 10 |
| 7/-46 | `Xooooooo43(21.3)` | `oooooooo43(2.4)` | — |
| 7/137 | `oooooooo35(1.4)` | `oooooooo32(1.6)` | — |
| 8/107 | `oooooooo43(1.9)` | `oooooooo43(0.0)` | — |
| 8/-75 | `hohooooo3(15.2)` | `oooooooo43(0.0)` | — |
| 9/-110 | `Xooooooo29(11.1)` | `oooooohX23(11.5)` | 14, 10 |
| 9/69 | `..Xooooo43(18.3)` | `oooooooo43(0.0)` | — |

## gtr-R-right

gtr R right made 108/128 hits 34 off 225.9s on main. The branch made 121/128 hits 15 off 132.3s. After the eight results the tool prints the lowest successful speed in km/h and total off-road seconds in parentheses.

| Junction / angle | Main | Branch | Lost success or new hit at (m) |
|---|---|---|---|
| 2/92 | `oooooooo31(10.3)` | `oooooooo27(5.8)` | — |
| 2/-91 | `Xooooooo33(12.9)` | `oooooooo28(6.1)` | — |
| 3/91 | `XooooohX5(14.1)` | `oooooXXX59(16.3)` | 18, 14 |
| 3/-91 | `ooooooho2(8.2)` | `ooooohoo7(7.4)` | 18 |
| 4/90 | `oooooooo34(4.1)` | `oooooooo33(8.6)` | — |
| 4/-90 | `XXXooooo33(24.3)` | `XXoooooo29(21.4)` | — |
| 6/89 | `Xooooooo43(8.4)` | `oooooooo43(0.0)` | — |
| 6/-90 | `Xooooooo43(10.4)` | `oooooooo40(0.4)` | — |
| 16/90 | `XXoooooo30(17.6)` | `oooooooo28(6.2)` | — |
| 16/-90 | `hhhooooo14(9.2)` | `oooooooo28(6.8)` | — |
| 17/90 | `XXhooooo28(17.6)` | `ooooohho7(8.1)` | 18, 14 |
| 17/-90 | `hhhooooo14(9.4)` | `oooooooo28(6.8)` | — |
| 20/-90 | `XXoooooh23(20.9)` | `ooooooXh28(11.9)` | 14 |
| 20/90 | `XXoooooh6(18.7)` | `oooooooX39(9.0)` | 10 |
| 21/-90 | `XXhooooh1(21.3)` | `ooooohhh3(9.5)` | 18, 14 |
| 21/90 | `XXoooooh10(18.4)` | `oooooooh1(8.1)` | — |

## golf-L-sharp

golf L sharp made 72/96 hits 8 off 182.5s on main. The branch made 84/96 hits 6 off 93.9s. After the eight results the tool prints the lowest successful speed in km/h and total off-road seconds in parentheses.

| Junction / angle | Main | Branch | Lost success or new hit at (m) |
|---|---|---|---|
| 0/-75 | `XXoooooo33(17.0)` | `oooooooo33(1.9)` | — |
| 0/107 | `ooooo...43(20.4)` | `ooooo...44(20.3)` | — |
| 1/115 | `hooooX..14(18.1)` | `ooooo...34(20.6)` | — |
| 1/-67 | `..oooooo43(20.9)` | `oooooooo41(0.5)` | — |
| 5/48 | `..X.oooo43(27.4)` | `oooooooo43(0.0)` | — |
| 5/-132 | `ooooo...34(12.2)` | `ooooo...27(20.6)` | — |
| 7/-46 | `...ooooo34(11.4)` | `oXohoooo14(6.5)` | 38, 27 |
| 7/137 | `ooooooo.35(11.4)` | `oooooooX32(9.1)` | 10 |
| 8/107 | `oooooooo40(2.5)` | `oooooXhh1(7.3)` | 18, 14, 10 |
| 8/-75 | `oooooooo43(11.8)` | `oooooooo43(0.0)` | — |
| 9/-110 | `oooooooo40(8.4)` | `oooooooo34(7.2)` | — |
| 9/69 | `XXXooooo43(21.0)` | `oooooooo43(0.0)` | — |

## golf-L-right

golf L right made 108/128 hits 33 off 228.8s on main. The branch made 119/128 hits 15 off 142.5s. After the eight results the tool prints the lowest successful speed in km/h and total off-road seconds in parentheses.

| Junction / angle | Main | Branch | Lost success or new hit at (m) |
|---|---|---|---|
| 2/92 | `oooooooo30(13.3)` | `ooooooo.36(10.6)` | 10 |
| 2/-91 | `Xooooooo32(11.9)` | `oooooooo28(5.9)` | — |
| 3/91 | `XooooohX1(14.6)` | `oooooXXX55(13.8)` | 18, 14 |
| 3/-91 | `ooooooho1(8.6)` | `oooooXoo43(13.1)` | 18 |
| 4/90 | `oooooooo34(3.0)` | `oooooooo31(5.0)` | — |
| 4/-90 | `XXXooooo29(26.3)` | `oXoooooo28(20.8)` | — |
| 6/89 | `Xooooooo43(9.7)` | `oooooooo41(0.0)` | — |
| 6/-90 | `Xooooooo43(9.3)` | `oooooooo43(0.5)` | — |
| 16/90 | `hXhooooo6(18.8)` | `oooooooo28(7.6)` | — |
| 16/-90 | `XXoooooo29(18.0)` | `oooooooo28(6.9)` | — |
| 17/90 | `hhhooooo12(10.8)` | `ooooohoo20(7.5)` | 18 |
| 17/-90 | `XXoooooo29(18.1)` | `oooooooo28(6.8)` | — |
| 20/-90 | `XXoooooX40(21.0)` | `oooooohX2(11.2)` | 14 |
| 20/90 | `hhhooooX12(13.3)` | `oooooohX1(11.9)` | 14 |
| 21/-90 | `XXoooooo29(18.7)` | `ooooohhh1(9.9)` | 18, 14, 10 |
| 21/90 | `hhhooooX12(13.2)` | `oooooohX3(11.1)` | 14 |

## golf-R-sharp

golf R sharp made 76/96 hits 14 off 180.9s on main. The branch made 85/96 hits 4 off 85.5s. After the eight results the tool prints the lowest successful speed in km/h and total off-road seconds in parentheses.

| Junction / angle | Main | Branch | Lost success or new hit at (m) |
|---|---|---|---|
| 0/-75 | `XXoooooo30(18.3)` | `oooooooo30(1.4)` | — |
| 0/107 | `ooooooo.29(12.4)` | `ooooo..o27(15.8)` | 18, 14 |
| 1/115 | `Xooooho.18(15.6)` | `ooooXo..34(20.1)` | 22, 14 |
| 1/-67 | `.h.ooooo17(24.3)` | `oooooooo40(0.0)` | — |
| 5/48 | `Xo.Xoooo36(15.2)` | `oooooooo43(0.0)` | — |
| 5/-132 | `hooo....14(20.1)` | `oooo...X27(31.6)` | 10 |
| 7/-46 | `Xhoohooo5(26.3)` | `oooooooo43(2.0)` | — |
| 7/137 | `oooooooo35(1.4)` | `oooooooo33(1.7)` | — |
| 8/107 | `oooooooo43(2.1)` | `oooooooo43(0.0)` | — |
| 8/-75 | `hohooooo17(15.1)` | `oooooooo40(0.0)` | — |
| 9/-110 | `.oooooo.36(11.9)` | `ooooooXX43(13.0)` | 14, 10 |
| 9/69 | `..Xooooo43(18.3)` | `oooooooo43(0.0)` | — |

## golf-R-right

golf R right made 105/128 hits 32 off 237.6s on main. The branch made 118/128 hits 16 off 144.3s. After the eight results the tool prints the lowest successful speed in km/h and total off-road seconds in parentheses.

| Junction / angle | Main | Branch | Lost success or new hit at (m) |
|---|---|---|---|
| 2/92 | `oooooooo32(11.5)` | `oooooooo27(6.6)` | — |
| 2/-91 | `Xooooooo31(13.4)` | `oooooooo28(6.7)` | — |
| 3/91 | `oooooohX2(12.7)` | `oooooXXX58(16.2)` | 18, 14 |
| 3/-91 | `ooooooho1(8.9)` | `ooooohoo0(8.3)` | 18 |
| 4/90 | `oooooooo35(4.4)` | `Xooooooo33(10.4)` | 45 |
| 4/-90 | `XXXooooo31(24.4)` | `XXoooooo29(21.4)` | — |
| 6/89 | `Xooooooo43(8.5)` | `oooooooo43(0.0)` | — |
| 6/-90 | `Xooooooo43(10.5)` | `oooooooo40(0.0)` | — |
| 16/90 | `XXoooooo29(18.1)` | `oooooooo28(6.8)` | — |
| 16/-90 | `hhhooooo12(10.8)` | `oooooooo28(7.4)` | — |
| 17/90 | `XXoooooo29(18.1)` | `ooooohho1(10.9)` | 18, 14 |
| 17/-90 | `hhhooooo12(10.8)` | `oooooooo28(7.5)` | — |
| 20/-90 | `XXoooooX32(22.1)` | `ooooooXh14(13.2)` | 14 |
| 20/90 | `XXoooooX40(20.5)` | `oooooooX38(9.1)` | — |
| 21/-90 | `XXhooooX7(22.2)` | `ooooohhX14(10.5)` | 18, 14 |
| 21/90 | `XXoooooX40(20.8)` | `oooooooX38(9.2)` | — |



## Handover

All 23 Chromium driving tests passed serially without weakening existing tests. Lint and typecheck passed. The on-time 107 degree turn at junction 0 reached 45 km/h LEFT and 48 RIGHT. The 115 degree turn at junction 1 reached 41 km/h on both sides from 90 and 120 km/h. GAS-only minimum was 73 outside junction 7 (65 to 66). Both steering response tests passed at 250 ms, including clearing a stopped traffic car. Fixed late turns 5 and 7 passed without damage.

GPS double-back passed all four timings on both sides on main, fe1d1c4 and 2e8a2f8. End speed and position matched main at 57 one-second on-route physics samples across three race routes. Full races and physical devices were not tested.

Remaining risk: junction 20 made all four turns per side in the town scenario, but some late attempts nearly stopped. The late -90 degree RIGHT turn reached 1 km/h versus 3 on main. Check this before merging. The accepted very late junction 0 LEFT miss remains. Review individual fixed-distance losses above.
