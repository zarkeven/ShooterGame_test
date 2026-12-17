// The downloaded models tools/bake-assets.js puts in the asset library (all CC0, see CREDITS.md).
// One line per model:  file | id | name | category | collide | size | tags [| tier]
//   file     the .obj in tools/assets/src/<pack>/ (copied there from downloads/<pack>/x/Models/OBJ format/)
//   id       key = <category slug>/<id> (see CAT_SLUG in bake-assets.js)
//   size     a number = height in metres; s<k> = scale the file by k (flat things: rugs, road tiles, floors)
//   tier     S (<= 300 tris), M (<= 800) or L (<= 2000); default by category (TIER in bake-assets.js)
export const PACKS = {
  'furniture-kit': {
    name: 'Kenney Furniture Kit', url: 'https://kenney.nl/assets/furniture-kit', items: `
bedSingle | bed_single | Single bed | Furniture | shape | 0.75 | bed bedroom interior | L
bedDouble | bed_double | Double bed | Furniture | shape | 0.75 | bed bedroom interior | L
bedBunk | bed_bunk | Bunk bed | Furniture | shape | 1.75 | bed bunk barracks interior | L
bench | bench_wood | Wooden bench | Furniture | shape | s2.1 | bench seat wood interior
bookcaseClosed | bookcase_full | Bookcase (books) | Furniture | shape | s2.1 | shelf books bookcase interior
bookcaseClosedDoors | bookcase_doors | Cabinet with doors | Furniture | shape | s2.1 | cabinet cupboard interior
bookcaseOpen | bookcase_empty | Empty bookcase | Furniture | shape | s2.1 | shelf bookcase empty interior
bookcaseOpenLow | bookcase_low | Low bookcase | Furniture | shape | s2.1 | shelf bookcase low interior
cabinetBedDrawer | nightstand | Nightstand | Furniture | box | s2.1 | bedside drawer bedroom interior
cabinetTelevision | tv_stand | TV stand | Furniture | shape | s2.1 | cabinet tv living interior
chair | chair_wood | Wooden chair | Furniture | shape | s2.1 | chair seat wood interior
chairDesk | chair_office | Office chair | Furniture | shape | 1.05 | chair office swivel interior
chairModernCushion | chair_modern | Modern chair | Furniture | shape | s2.1 | chair seat modern interior
coatRackStanding | coat_rack | Coat stand | Furniture | box | s2.1 | coat rack hall interior
desk | desk | Desk | Furniture | shape | s2.1 | desk table office interior
deskCorner | desk_corner | Corner desk | Furniture | shape | s2.1 | desk table office corner interior
loungeChair | armchair | Armchair | Furniture | shape | s2.1 | armchair seat living interior
loungeChairRelax | recliner | Recliner | Furniture | shape | 1.05 | armchair recliner seat living interior
loungeSofa | sofa | Sofa | Furniture | shape | s2.1 | sofa couch living interior | L
loungeSofaLong | sofa_long | Long sofa | Furniture | shape | s2.1 | sofa couch living interior | L
loungeSofaCorner | sofa_corner | Corner sofa | Furniture | shape | s2.1 | sofa couch corner living interior | L
loungeDesignSofa | sofa_modern | Modern sofa | Furniture | shape | s2.1 | sofa couch modern interior | L
loungeSofaOttoman | ottoman | Ottoman | Furniture | shape | s2.1 | footstool pouf living interior
sideTable | side_table | Side table | Furniture | shape | s2.1 | table side interior
sideTableDrawers | side_table_drawers | Chest of drawers | Furniture | shape | s2.1 | drawers dresser interior
stoolBar | stool_bar | Bar stool | Furniture | shape | s2.1 | stool bar seat interior
table | table_dining | Dining table | Furniture | shape | s2.1 | table dining wood interior
tableCoffee | table_coffee | Coffee table | Furniture | shape | s2.1 | table coffee living interior
tableCross | table_trestle | Trestle table | Furniture | shape | s2.1 | table wood interior
tableRound | table_round | Round table | Furniture | shape | s2.1 | table round interior
kitchenBar | kitchen_bar | Breakfast bar | Kitchen & Bath | shape | s2.1 | counter bar kitchen interior
kitchenCabinet | kitchen_cabinet | Kitchen cabinet | Kitchen & Bath | shape | s2.1 | counter cabinet kitchen interior
kitchenCabinetDrawer | kitchen_drawers | Kitchen drawers | Kitchen & Bath | shape | s2.1 | counter drawers kitchen interior
kitchenCabinetCornerInner | kitchen_corner | Kitchen corner unit | Kitchen & Bath | shape | s2.1 | counter corner kitchen interior
kitchenCabinetUpper | kitchen_wall_cabinet | Wall cupboard | Kitchen & Bath | box | s2.1 | cupboard wall kitchen interior
kitchenFridge | fridge | Fridge | Kitchen & Bath | box | s2.1 | fridge refrigerator kitchen interior
kitchenFridgeLarge | fridge_large | American fridge | Kitchen & Bath | box | s2.1 | fridge refrigerator kitchen interior
kitchenFridgeSmall | fridge_small | Small fridge | Kitchen & Bath | box | s2.1 | fridge refrigerator kitchen interior
kitchenSink | kitchen_sink | Kitchen sink unit | Kitchen & Bath | shape | s2.1 | sink counter kitchen interior
kitchenStoveElectric | stove | Cooker | Kitchen & Bath | shape | s2.1 | stove cooker oven kitchen interior
hoodModern | cooker_hood | Cooker hood | Kitchen & Bath | none | s2.1 | hood extractor kitchen interior | S
kitchenMicrowave | microwave | Microwave | Kitchen & Bath | box | 0.3 | microwave kitchen interior | S
kitchenCoffeeMachine | coffee_machine | Coffee machine | Kitchen & Bath | box | s2.1 | coffee kitchen interior | S
kitchenBlender | blender | Blender | Kitchen & Bath | none | s2.1 | blender kitchen interior | S
dryer | dryer | Tumble dryer | Kitchen & Bath | box | s2.1 | dryer laundry interior
trashcan | bin_pedal | Pedal bin | Kitchen & Bath | box | 0.6 | bin trash kitchen interior | S
toilet | toilet | Toilet | Kitchen & Bath | shape | 0.8 | toilet bathroom interior
toiletSquare | toilet_square | Square toilet | Kitchen & Bath | shape | 0.8 | toilet bathroom interior
bathroomSink | basin | Pedestal basin | Kitchen & Bath | shape | 0.95 | sink basin bathroom interior
bathroomMirror | bathroom_mirror | Bathroom mirror | Kitchen & Bath | none | s2.1 | mirror bathroom wall interior | S
computerScreen | monitor | Computer monitor | Office & Electronics | box | 0.42 | computer monitor screen office
computerKeyboard | keyboard | Keyboard | Office & Electronics | none | s1.6 | computer keyboard office
laptop | laptop | Laptop | Office & Electronics | none | 0.22 | computer laptop office
televisionModern | tv_flat | Flat-screen TV | Office & Electronics | box | s2.1 | tv television screen living
televisionVintage | tv_old | Old TV | Office & Electronics | box | s2.1 | tv television old living | M
speaker | speaker_tall | Floor speaker | Office & Electronics | box | s2.1 | speaker audio living | M
lampRoundFloor | lamp_floor_round | Floor lamp (round) | Decor & Lighting | box | s2.1 | lamp light floor interior
lampSquareFloor | lamp_floor_square | Floor lamp (square) | Decor & Lighting | box | s2.1 | lamp light floor interior
lampRoundTable | lamp_table_round | Table lamp (round) | Decor & Lighting | none | s2.1 | lamp light table interior
lampSquareTable | lamp_table_square | Table lamp (square) | Decor & Lighting | none | s2.1 | lamp light table interior
lampSquareCeiling | lamp_ceiling | Ceiling lamp | Decor & Lighting | none | s2.1 | lamp light ceiling interior
lampWall | lamp_wall | Wall lamp | Decor & Lighting | none | s2.1 | lamp light wall interior
ceilingFan | ceiling_fan | Ceiling fan | Decor & Lighting | none | s2.1 | fan ceiling interior | M
pottedPlant | plant_potted | Potted plant | Decor & Lighting | box | s2.1 | plant pot interior
plantSmall1 | plant_small | Small pot plant | Decor & Lighting | none | s2.1 | plant pot small interior
rugRectangle | rug_rect | Rectangular rug | Decor & Lighting | none | s2.1 | rug carpet floor interior
rugSquare | rug_square | Square rug | Decor & Lighting | none | s2.1 | rug carpet floor interior
rugRound | rug_round | Round rug | Decor & Lighting | none | s2.1 | rug carpet floor round interior | M
pillow | pillow | Pillow | Decor & Lighting | none | s2.1 | pillow cushion bedroom interior
books | books | Books | Clutter | none | s2.1 | books clutter interior
cardboardBoxClosed | cardboard_box | Cardboard box | Clutter | box | s2.1 | box cardboard storage
cardboardBoxOpen | cardboard_box_open | Open cardboard box | Clutter | box | s2.1 | box cardboard storage open
doorway | door_frame | Door with frame | Structures | shape | 2.1 | door frame interior | M
doorwayOpen | door_frame_open | Empty door frame | Structures | shape | 2.1 | door frame doorway interior | M
paneling | wall_panel | Wall panelling | Structures | none | s2.1 | wall panel interior | M
stairs | stairs_wood | Wooden staircase | Structures | shape | 2.8 | stairs staircase interior
stairsOpen | stairs_open | Open staircase | Structures | shape | 2.8 | stairs staircase interior
`},
  'survival-kit': {
    name: 'Kenney Survival Kit', url: 'https://kenney.nl/assets/survival-kit', items: `
box | crate_wood | Wooden crate | Industrial | box | 0.65 | crate box wood storage | M
box-large | crate_wood_long | Long wooden crate | Industrial | box | 0.65 | crate box wood storage | M
box-open | crate_wood_open | Open wooden crate | Industrial | shape | 0.8 | crate box wood open storage | M
bucket | bucket | Bucket | Clutter | box | 0.4 | bucket pail
bottle | bottle_glass | Glass bottle | Clutter | none | 0.3 | bottle glass
campfire-pit | campfire | Campfire | Rural & Farm | none | 0.3 | campfire fire camp
bedroll | bedroll | Bedroll | Military | none | 0.3 | bedroll sleeping camp
fence-fortified | palisade | Palisade fence | Fences & Walls | shape | 1.6 | fence palisade wood
signpost | signpost_wood | Wooden signpost | Signs & Traffic | box | 1.4 | sign signpost wood
tent | tent_ridge | Ridge tent | Military | shape | 1.6 | tent camp
tent-canvas | tent_canvas | Canvas tent | Military | shape | 1.6 | tent camp canvas
workbench | workbench_wood | Wooden workbench | Industrial | shape | 0.9 | workbench table tools
tool-shovel | shovel | Shovel | Clutter | none | 1.1 | shovel tool
tool-pickaxe | pickaxe | Pickaxe | Clutter | none | 0.9 | pickaxe tool
tool-axe | axe | Axe | Clutter | none | 0.8 | axe tool
resource-planks | planks_pile | Pile of planks | Industrial | box | 0.3 | planks wood pile
structure-canvas | lean_to | Canvas lean-to | Military | shape | 2.2 | shelter canvas camp | L
`},
  'nature-kit': {
    name: 'Kenney Nature Kit', url: 'https://kenney.nl/assets/nature-kit', items: `
tree_default | tree_round | Round tree | Trees | shape | 6 | tree deciduous
tree_oak | tree_oak | Oak | Trees | shape | 6 | tree oak deciduous
tree_oak_fall | tree_oak_autumn | Oak (autumn) | Trees | shape | 6 | tree oak autumn
tree_detailed | tree_leafy | Leafy tree | Trees | shape | 5.5 | tree deciduous
tree_fat | tree_bushy | Bushy tree | Trees | shape | 4.5 | tree deciduous
tree_plateau | tree_flat_top | Flat-top tree | Trees | shape | 5.5 | tree savanna
tree_thin_fall | tree_birch_autumn | Thin tree (autumn) | Trees | shape | 5 | tree autumn thin
tree_blocks_dark | tree_blocky | Blocky tree | Trees | shape | 4.5 | tree
tree_cone | tree_cone | Cone tree | Trees | shape | 6 | tree conifer
tree_pineDefaultA | tree_pine | Pine | Trees | shape | 7 | tree pine conifer
tree_pineTallD | tree_pine_tall | Tall pine | Trees | shape | 9 | tree pine conifer tall
tree_pineRoundC | tree_pine_round | Round pine | Trees | shape | 6 | tree pine conifer
tree_pineSmallA | tree_pine_small | Small pine | Trees | shape | 3.5 | tree pine conifer small
tree_palm | tree_palm | Palm | Trees | shape | 6.5 | tree palm tropical
tree_palmBend | tree_palm_bent | Bent palm | Trees | shape | 6 | tree palm tropical
rock_largeA | rock_slab | Rock slab | Rocks | shape | 0.9 | rock stone
rock_largeB | rock_large_b | Large rock | Rocks | shape | 1.5 | rock stone
rock_largeD | rock_large_d | Large boulder | Rocks | shape | 1.9 | rock stone boulder
rock_largeF | rock_large_f | Wide boulder | Rocks | shape | 1.6 | rock stone boulder
rock_tallA | rock_tall_a | Tall rock | Rocks | shape | 3.4 | rock stone tall
rock_tallB | rock_tall_b | Rock column | Rocks | shape | 3 | rock stone tall
rock_tallG | rock_spire | Rock spire | Rocks | shape | 2.6 | rock stone tall
rock_smallA | rock_small_a | Small rock | Rocks | box | 0.4 | rock stone small
rock_smallG | rock_small_flat | Flat rock | Rocks | box | 0.5 | rock stone small
rock_smallH | rock_small_round | Round rock | Rocks | box | 0.8 | rock stone small
rock_smallFlatA | stepping_stone | Stepping stone | Rocks | none | 0.15 | rock stone flat path
stone_largeC | stone_grey_large | Grey boulder | Rocks | shape | 1.1 | rock stone grey
stone_tallH | stone_grey_tall | Grey standing stone | Rocks | shape | 2.4 | rock stone grey tall
cliff_block_rock | cliff_block | Cliff block | Rocks | shape | 4 | cliff rock block
cliff_large_rock | cliff_face | Cliff face | Rocks | shape | 4 | cliff rock wall
cliff_top_rock | cliff_top | Cliff top | Rocks | shape | 4 | cliff rock edge
cliff_blockSlopeWalls_rock | cliff_slope | Cliff slope | Rocks | shape | 4 | cliff rock slope ramp
cliff_steps_rock | cliff_steps | Cliff steps | Rocks | shape | 4 | cliff rock steps stairs
cliff_cornerInnerLarge_rock | cliff_corner | Cliff inner corner | Rocks | shape | 4 | cliff rock corner
plant_bush | bush_round | Round bush | Plants | box | 0.8 | bush shrub
plant_bushDetailed | bush_large | Large bush | Plants | box | 1.2 | bush shrub
plant_bushLarge | bush_wide | Wide bush | Plants | box | 0.8 | bush shrub
plant_bushTriangle | bush_pointy | Pointy bush | Plants | box | 1.0 | bush shrub
grass | grass_tuft | Grass tuft | Plants | none | 0.5 | grass
grass_large | grass_clump | Grass clump | Plants | none | 0.6 | grass
flower_redA | flowers_red | Red flowers | Plants | none | 0.6 | flower
flower_yellowB | flowers_yellow | Yellow flowers | Plants | none | 0.4 | flower
flower_purpleB | flowers_purple | Purple flowers | Plants | none | 0.5 | flower
mushroom_redGroup | mushrooms_red | Red mushrooms | Plants | none | 0.35 | mushroom fungus
mushroom_tanGroup | mushrooms_tan | Tan mushrooms | Plants | none | 0.35 | mushroom fungus
cactus_short | cactus_short | Short cactus | Plants | box | 1.3 | cactus desert
cactus_tall | cactus_tall | Tall cactus | Plants | box | 2.2 | cactus desert
crops_cornStageD | corn_plant | Corn plant | Rural & Farm | none | 2.0 | corn crop farm
crop_pumpkin | pumpkin | Pumpkin | Rural & Farm | box | 0.45 | pumpkin crop farm
crop_melon | melon | Melon | Rural & Farm | box | 0.45 | melon crop farm
lily_large | lily_pad | Lily pads | Plants | none | 0.15 | lily water pond
hanging_moss | moss_hanging | Hanging moss | Plants | none | 1.2 | moss vine hanging
stump_old | stump_old | Old stump | Trees | box | 0.8 | stump tree wood
stump_oldTall | stump_tall | Tall broken stump | Trees | box | 1.8 | stump tree dead
stump_round | stump_round | Round stump | Trees | box | 0.6 | stump tree wood
log | log | Log | Trees | box | 0.5 | log wood fallen
log_large | log_large | Large log | Trees | shape | 1.2 | log wood fallen
log_stack | log_stack | Log stack | Rural & Farm | shape | 1.0 | logs firewood stack
log_stackLarge | log_stack_large | Large log stack | Rural & Farm | shape | 1.0 | logs firewood stack
fence_planks | fence_planks | Plank fence | Fences & Walls | shape | 1.2 | fence wood planks
fence_simple | fence_rail | Rail fence | Fences & Walls | shape | 1.2 | fence wood rail
fence_gate | fence_gate_wood | Wooden gate | Fences & Walls | shape | 1.2 | fence gate wood
bridge_wood | bridge_wood | Wooden footbridge | Rural & Farm | shape | 1.3 | bridge wood
bridge_stone | bridge_stone | Stone footbridge | Rural & Farm | shape | 1.3 | bridge stone
canoe | canoe | Canoe | Docks & Water | shape | 0.6 | canoe boat
campfire_stones | fire_ring | Fire ring | Rural & Farm | none | 0.25 | campfire stones
tent_detailedOpen | tent_open | Open tent | Military | shape | 1.9 | tent camp
sign | sign_wood | Wooden sign | Signs & Traffic | box | 1.4 | sign wood
statue_column | column | Stone column | Graveyard & Monuments | shape | 3.5 | column pillar stone ruin
statue_columnDamaged | column_broken | Broken column | Graveyard & Monuments | shape | 2.4 | column pillar stone ruin broken
statue_obelisk | obelisk | Obelisk | Graveyard & Monuments | shape | 3 | obelisk monument stone
statue_ring | stone_ring | Stone ring | Graveyard & Monuments | shape | 2.8 | monument stone ring
statue_head | stone_head | Stone head | Graveyard & Monuments | shape | 3.4 | statue head monument
pot_large | planter_large | Large clay pot | Decor & Lighting | box | 0.6 | pot planter clay
pot_small | planter_small | Small clay pot | Decor & Lighting | box | 0.8 | pot planter clay
`},
  'city-kit-roads': {
    name: 'Kenney City Kit (Roads)', url: 'https://kenney.nl/assets/city-kit-roads', items: `
construction-barrier | roadworks_barrier | Roadworks barrier | Signs & Traffic | box | 1.0 | barrier roadworks construction | M
construction-cone | cone_roadworks | Roadworks cone | Signs & Traffic | box | 0.7 | cone traffic roadworks
construction-fence | roadworks_fence | Roadworks fence | Signs & Traffic | shape | 1.2 | fence barrier roadworks | M
construction-light | roadworks_light | Warning lamp | Signs & Traffic | box | 1.4 | lamp warning roadworks
dumpster | dumpster_green | Dumpster | Street | shape | 1.3 | dumpster skip bin trash
electricity-pole-single | utility_pole_single | Utility pole (single) | Street | box | 9 | pole electricity power | M
light-curved | street_light | Street light | Street | box | 6.5 | lamp post street light
light-curved-double | street_light_double | Double street light | Street | box | 6.5 | lamp post street light | M
road-sign-stop | sign_stop | Stop sign | Signs & Traffic | box | 2.4 | sign stop road
road-sign-warning | sign_warning | Warning sign | Signs & Traffic | box | 2.4 | sign warning road
road-sign-empty | sign_post | Sign post | Signs & Traffic | box | 2.4 | sign post road
road-sign-street | sign_street | Street name sign | Signs & Traffic | box | 2.6 | sign street road | M
sign-highway | sign_gantry | Overhead road sign | Signs & Traffic | shape | 6 | sign highway gantry | M
traffic-light | traffic_light | Traffic light | Signs & Traffic | box | 4 | traffic light signal | M
traffic-light-hanging | traffic_light_arm | Traffic light with arm | Signs & Traffic | box | 5.5 | traffic light signal | M
bridge-pillar-wide | bridge_pillar | Bridge pillar | Structures | shape | 5 | pillar bridge concrete | M
road-straight | road_straight | Road (straight) | Street | shape | s8 | road asphalt tile | M
road-bend | road_bend | Road (bend) | Street | shape | s8 | road asphalt tile | M
road-crossroad | road_crossroad | Road (crossroads) | Street | shape | s8 | road asphalt tile junction | M
road-intersection | road_t_junction | Road (T-junction) | Street | shape | s8 | road asphalt tile junction | M
road-crossing | road_crossing | Road (zebra crossing) | Street | shape | s8 | road asphalt tile crossing | M
road-end | road_end | Road (end) | Street | shape | s8 | road asphalt tile | M
`},
  'city-kit-commercial': {
    name: 'Kenney City Kit (Commercial)', url: 'https://kenney.nl/assets/city-kit-commercial', items: `
detail-awning | awning | Shop awning | Street | none | s5 | awning shop canopy
detail-awning-wide | awning_wide | Wide shop awning | Street | none | s5 | awning shop canopy
detail-overhang | canopy | Concrete canopy | Street | none | s5 | canopy overhang
detail-parasol-a | parasol | Parasol | Street | box | 2.4 | parasol umbrella cafe
low-detail-building-a | backdrop_tower_a | Backdrop tower A | Structures | box | 32 | building tower backdrop distant
low-detail-building-b | backdrop_tower_b | Backdrop tower B | Structures | box | 36 | building tower backdrop distant
low-detail-building-h | backdrop_tower_h | Backdrop tower H | Structures | box | 34 | building tower backdrop distant
low-detail-building-n | backdrop_block_n | Backdrop low block | Structures | box | 11 | building backdrop distant
low-detail-building-wide-a | backdrop_wide_a | Backdrop wide block A | Structures | box | 17 | building backdrop distant
low-detail-building-wide-b | backdrop_wide_b | Backdrop wide block B | Structures | box | 18 | building backdrop distant
`},
  'city-kit-suburban': {
    name: 'Kenney City Kit (Suburban)', url: 'https://kenney.nl/assets/city-kit-suburban', items: `
building-type-h | house_bungalow | Bungalow (shell) | Structures | shape | 5.7 | house bungalow building suburban
building-type-i | house_small | Small house (shell) | Structures | shape | 5.7 | house building suburban
fence | fence_picket_white | Picket fence | Fences & Walls | shape | 1.0 | fence picket garden
fence-1x3 | fence_garden_corner | Garden fence corner | Fences & Walls | shape | 1.0 | fence picket garden corner
fence-low | fence_garden_low | Low garden fence | Fences & Walls | shape | 0.6 | fence garden low
planter | planter_box | Planter box | Street | shape | 0.7 | planter flowers garden | M
tree-large | tree_lollipop | Lollipop tree | Trees | shape | 6 | tree street
tree-small | tree_lollipop_small | Small lollipop tree | Trees | shape | 4.4 | tree street
`},
  'city-kit-industrial': {
    name: 'Kenney City Kit (Industrial)', url: 'https://kenney.nl/assets/city-kit-industrial', items: `
chimney-small | chimney_small | Small chimney stack | Industrial | box | 6 | chimney stack factory | M
chimney-medium | chimney_medium | Chimney stack | Industrial | box | 15 | chimney stack factory | L
chimney-large | chimney_large | Large chimney stack | Industrial | shape | 13 | chimney stack factory | L
detail-tank | fuel_tank | Fuel tank | Industrial | shape | 3.2 | tank fuel industrial
detail-tank-large | storage_tank | Storage tank | Industrial | shape | 7 | tank storage silo industrial | L
solar-panel-portrait | solar_panel | Solar panel | Industrial | shape | 2.4 | solar panel energy
solar-panel-flat | solar_panel_flat | Flat solar panel | Industrial | shape | 0.4 | solar panel energy roof
water-tower | water_tower | Water tower | Structures | shape | 16 | water tower tank | L
building-h | warehouse_small | Small warehouse (shell) | Structures | shape | 6.6 | warehouse building industrial shed | L
building-k | workshop | Workshop (shell) | Structures | shape | 7 | workshop building industrial | L
`},
  'car-kit': {
    name: 'Kenney Car Kit', url: 'https://kenney.nl/assets/car-kit', items: `
debris-tire | tyre_loose | Loose tyre | Debris & Wrecks | box | 0.7 | tyre tire wheel debris
debris-door | car_door | Car door | Debris & Wrecks | box | 1.1 | car door debris
debris-bumper | car_bumper | Car bumper | Debris & Wrecks | none | 0.45 | car bumper debris
debris-plate-b | sheet_metal_bent | Bent sheet metal | Debris & Wrecks | none | 0.25 | metal plate debris
debris-drivetrain-axle | car_axle | Car axle | Debris & Wrecks | none | 0.35 | car axle debris
`},
  'graveyard-kit': {
    name: 'Kenney Graveyard Kit', url: 'https://kenney.nl/assets/graveyard-kit', items: `
gravestone-round | gravestone_round | Round gravestone | Graveyard & Monuments | box | 1.0 | gravestone grave headstone
gravestone-cross | gravestone_cross | Cross gravestone | Graveyard & Monuments | box | 1.5 | gravestone grave cross
gravestone-broken | gravestone_broken | Broken gravestone | Graveyard & Monuments | box | 0.6 | gravestone grave broken
gravestone-decorative | gravestone_ornate | Ornate gravestone | Graveyard & Monuments | box | 1.1 | gravestone grave headstone
gravestone-roof | gravestone_gabled | Gabled gravestone | Graveyard & Monuments | box | 1.1 | gravestone grave headstone
cross-wood | grave_cross_wood | Wooden cross | Graveyard & Monuments | box | 1.7 | cross grave wood
coffin | coffin | Coffin | Graveyard & Monuments | box | 0.6 | coffin
crypt | crypt | Crypt | Graveyard & Monuments | shape | 2.2 | crypt tomb mausoleum | L
crypt-large | mausoleum | Mausoleum | Graveyard & Monuments | shape | 3.6 | crypt tomb mausoleum | L
bench | bench_park_iron | Iron park bench | Street | shape | 0.95 | bench seat park
bench-damaged | bench_park_broken | Broken park bench | Debris & Wrecks | shape | 0.95 | bench broken park
brick-wall | wall_brick | Brick wall | Fences & Walls | shape | 1.6 | wall brick
stone-wall | wall_stone | Stone wall | Fences & Walls | shape | 1.4 | wall stone
stone-wall-damaged | wall_stone_damaged | Damaged stone wall | Fences & Walls | shape | 1.4 | wall stone broken
stone-wall-column | wall_stone_pillar | Stone wall with pillar | Fences & Walls | shape | 1.65 | wall stone pillar
iron-fence | fence_iron | Iron railings | Fences & Walls | shape | 1.8 | fence iron railings
iron-fence-border-gate | gate_iron | Iron gate | Fences & Walls | shape | 1.6 | gate iron
candle | candle | Candle | Decor & Lighting | none | 0.25 | candle
pillar-obelisk | obelisk_small | Small obelisk | Graveyard & Monuments | box | 2 | obelisk monument
column-large | column_large | Large column | Graveyard & Monuments | shape | 4.5 | column pillar stone
altar-stone | altar | Stone altar | Graveyard & Monuments | shape | 1.0 | altar stone table
pine-crooked | tree_pine_crooked | Crooked pine | Trees | shape | 7 | tree pine crooked spooky
rocks-tall | rocks_pile_tall | Rock pile | Rocks | shape | 1.2 | rocks stones pile
hay-bale | hay_bale | Hay bale | Rural & Farm | box | 0.75 | hay bale farm straw
debris | rubble_stone | Stone rubble | Debris & Wrecks | shape | 0.35 | rubble stone debris
debris-wood | debris_planks | Broken planks | Debris & Wrecks | none | 0.2 | debris wood planks
fire-basket | fire_basket | Fire basket | Decor & Lighting | box | 0.4 | brazier fire | M
`},
  'holiday-kit': {
    name: 'Kenney Holiday Kit', url: 'https://kenney.nl/assets/holiday-kit', items: `
bench | bench_log | Log bench | Rural & Farm | shape | 0.9 | bench seat wood
lantern | lantern_post | Lantern post | Street | box | 3 | lamp post lantern
rocks-medium | rocks_snowy | Snowy rock group | Rocks | shape | 1.3 | rocks snow winter
rocks-large | rocks_snowy_large | Large snowy rocks | Rocks | shape | 3 | rocks snow winter | L
snow-pile | snow_pile | Snow pile | Rocks | none | 0.3 | snow pile winter
snow-bunker | snow_wall | Snow wall | Military | shape | 0.8 | snow wall cover winter
tree-snow-a | tree_fir_snowy | Snowy fir | Trees | shape | 7 | tree fir snow winter conifer
tree | tree_fir | Fir | Trees | shape | 7 | tree fir conifer
cabin-wall | log_wall | Log wall | Fences & Walls | shape | 2.6 | wall logs cabin
cabin-window-a | log_wall_window | Log wall with window | Fences & Walls | shape | 2.6 | wall logs cabin window
cabin-doorway | log_wall_door | Log wall with doorway | Fences & Walls | shape | 2.6 | wall logs cabin door
cabin-fence | log_fence | Log fence | Fences & Walls | shape | 1.0 | fence logs
`},
  'pirate-kit': {
    name: 'Kenney Pirate Kit', url: 'https://kenney.nl/assets/pirate-kit', items: `
crate | crate_cargo | Cargo crate | Docks & Water | box | 0.75 | crate box cargo
chest | treasure_chest | Iron-bound chest | Clutter | box | 0.6 | chest box | M
cannon | cannon_old | Old cannon | Graveyard & Monuments | shape | 1.1 | cannon monument old
cannon-ball | cannonballs | Cannonball | Clutter | none | 0.25 | cannonball iron
palm-straight | tree_palm_tall | Tall palm | Trees | shape | 8 | tree palm tropical
rocks-a | sea_rocks_a | Sea rocks | Rocks | shape | 3 | rocks coast
structure | stilt_frame | Stilt frame | Docks & Water | shape | 3 | stilts frame wood
structure-platform-dock | jetty | Jetty section | Docks & Water | shape | 1.5 | dock jetty pier wood
structure-platform | wood_platform | Wooden platform | Docks & Water | shape | 1.0 | platform deck wood
platform-planks | plank_walk | Plank walkway | Docks & Water | shape | 0.45 | planks walkway
tower-watch | lookout_hut | Lookout hut | Structures | shape | 3 | lookout tower hut wood | L
tool-paddle | oar | Oar | Docks & Water | none | 2.2 | oar paddle
bottle | bottle_rum | Dark bottle | Clutter | none | 0.3 | bottle glass
grass-plant | fern | Fern | Plants | none | 0.6 | fern plant
`},
  'fantasy-town-kit': {
    name: 'Kenney Fantasy Town Kit', url: 'https://kenney.nl/assets/fantasy-town-kit', items: `
cart | hand_cart | Hand cart | Rural & Farm | shape | 1.1 | cart wagon wood | L
fountain-square-detail | fountain_square | Square fountain | Graveyard & Monuments | shape | 1.0 | fountain water plaza | L
lantern | lantern_iron | Iron lantern post | Street | box | 3.2 | lamp lantern post | M
stall | market_stall_bare | Market stall frame | Street | shape | 1.2 | market stall table
stall-red | market_stall_red | Market stall (red) | Street | shape | 2.7 | market stall awning
wheel | cart_wheel | Cart wheel | Rural & Farm | box | 1.0 | wheel cart wood
hedge | hedge_low | Low hedge | Plants | shape | 0.6 | hedge garden
hedge-large | hedge_tall | Tall hedge | Plants | shape | 1.6 | hedge garden
hedge-large-curved | hedge_tall_curve | Tall hedge (curve) | Plants | shape | 1.6 | hedge garden curve
fence | fence_rustic | Rustic fence | Fences & Walls | shape | 1.0 | fence wood rustic
fence-broken | fence_rustic_broken | Broken rustic fence | Fences & Walls | shape | 1.0 | fence wood broken
rock-large | rock_mossy | Mossy boulder | Rocks | shape | 2 | rock boulder moss
rock-wide | rock_mossy_wide | Wide mossy rock | Rocks | shape | 1.6 | rock boulder moss
tree-high-round | tree_poplar | Poplar | Trees | shape | 8 | tree poplar
tree-crooked | tree_crooked | Crooked tree | Trees | shape | 6 | tree crooked
banner-red | banner_red | Red banner | Decor & Lighting | none | 1.7 | banner flag wall
pillar-stone | pillar_stone_thin | Thin stone pillar | Structures | box | 2.6 | pillar stone | M
stairs-stone | stairs_stone | Stone steps | Structures | shape | 1.3 | stairs steps stone | M
stairs-stone-handrail | stairs_stone_rail | Stone steps with rail | Structures | shape | 1.9 | stairs steps stone railing | M
overhang | door_canopy | Door canopy | Structures | none | 0.85 | canopy overhang roof | M
`},
  'retro-urban-kit': {
    name: 'Kenney Retro Urban Kit', url: 'https://kenney.nl/assets/retro-urban-kit', items: `
detail-barrier-strong-type-a | jersey_barrier | Jersey barrier | Military | shape | 0.85 | barrier concrete jersey cover
detail-barrier-strong-damaged | jersey_barrier_damaged | Damaged jersey barrier | Military | shape | 0.85 | barrier concrete jersey cover damaged
detail-barrier-type-a | barrier_rail | Steel barrier | Signs & Traffic | shape | 1.1 | barrier crowd steel | M
detail-bench | bench_slats | Slatted bench | Street | shape | 0.85 | bench seat park
detail-dumpster-closed | dumpster_closed | Skip (closed) | Street | shape | 1.4 | dumpster skip bin trash
detail-dumpster-open | dumpster_open | Skip (open) | Street | shape | 1.4 | dumpster skip bin trash
detail-light-single | lamp_post_modern | Modern lamp post | Street | box | 5.5 | lamp post street light
pallet | pallet_large | Large pallet | Industrial | shape | 0.18 | pallet wood
pallet-small | pallet_small | Small pallet | Industrial | shape | 0.15 | pallet wood
scaffolding-structure | scaffold_bay | Scaffold bay | Industrial | shape | 2.5 | scaffolding scaffold
scaffolding-poles | scaffold_poles | Scaffold poles | Industrial | shape | 2.5 | scaffolding scaffold poles
wall-broken-type-a | wall_ruined_low | Ruined wall (low) | Debris & Wrecks | shape | 1.2 | wall ruined broken rubble
wall-broken-type-b | wall_ruined | Ruined wall | Debris & Wrecks | shape | 1.5 | wall ruined broken rubble
wall-fence | wall_with_fence | Wall with fence | Fences & Walls | shape | 1.6 | wall fence
detail-bricks-type-a | bricks_pile | Pile of bricks | Debris & Wrecks | none | 0.35 | bricks pile rubble
detail-beam | steel_beam | Steel beam | Industrial | shape | 0.4 | beam girder steel
roof-metal-type-a | lean_to_roof | Metal lean-to roof | Structures | shape | 1.5 | roof metal shelter | M
`},
  'factory-kit': {
    name: 'Kenney Factory Kit', url: 'https://kenney.nl/assets/factory-kit', items: `
box-small | crate_plastic | Plastic tote | Industrial | box | 0.5 | crate box plastic storage
box-large | crate_plastic_large | Large plastic tote | Industrial | box | 0.55 | crate box plastic storage
machine | machine_press | Press machine | Industrial | shape | 1.9 | machine factory press
hopper-round | hopper | Hopper | Industrial | shape | 2.0 | hopper funnel factory
hopper-high-square | hopper_tall | Tall square hopper | Industrial | shape | 3.0 | hopper funnel factory
robot-arm-a | robot_arm | Robot arm | Industrial | shape | 3.2 | robot arm factory machine
screen-panel-small | control_panel | Control panel | Industrial | box | 1.4 | control panel console screen
screen-wide | control_desk | Control desk | Industrial | shape | 1.2 | control desk console screen
lever-single | lever | Floor lever | Industrial | none | 0.6 | lever control
warning-traffic | bollard_warning | Warning bollard | Signs & Traffic | box | 1.2 | bollard warning | M
warning-orange | bollard_orange | Orange bollard | Signs & Traffic | box | 1.0 | bollard warning | M
pipe-large | pipe_section | Large pipe section | Industrial | shape | 1.0 | pipe tube industrial
conveyor | conveyor | Conveyor | Industrial | shape | 0.4 | conveyor belt factory
conveyor-long | conveyor_long | Long conveyor | Industrial | shape | 0.4 | conveyor belt factory
door | door_industrial | Industrial door | Structures | shape | 2.2 | door industrial | M
catwalk-straight | catwalk | Catwalk | Industrial | shape | 1.2 | catwalk walkway railing
crane | gantry_crane | Gantry crane | Industrial | shape | 6 | crane gantry factory | L
`},
  'castle-kit': {
    name: 'Kenney Castle Kit', url: 'https://kenney.nl/assets/castle-kit', items: `
wall | castle_wall | Castle wall | Fences & Walls | shape | 4 | wall castle stone
tower-square | castle_tower | Square tower | Structures | shape | 4 | tower castle stone | M
metal-gate | portcullis | Portcullis | Fences & Walls | shape | 3 | gate portcullis iron
flag-banner-long | banner_long | Long banner | Decor & Lighting | none | 4 | banner flag
bridge-straight | bridge_arch | Stone arch bridge | Structures | shape | 3.5 | bridge arch stone | M
`},
  'racing-kit': {
    name: 'Kenney Racing Kit', url: 'https://kenney.nl/assets/racing-kit', items: `
barrierWall | barrier_concrete_long | Concrete barrier | Signs & Traffic | shape | 0.8 | barrier concrete road | M
barrierRed | barrier_block_red | Red barrier block | Signs & Traffic | box | 0.8 | barrier block road
grandStand | grandstand | Grandstand | Structures | shape | 4 | grandstand seating stand | M
grandStandCovered | grandstand_covered | Covered grandstand | Structures | shape | 5.2 | grandstand seating stand roof | M
tent | gazebo | Gazebo tent | Military | shape | 2.8 | tent gazebo canopy
tentClosed | gazebo_closed | Closed gazebo tent | Military | shape | 2.8 | tent gazebo canopy
pitsGarage | garage_open | Open garage | Structures | shape | 3.5 | garage building | M
pitsOffice | portable_office | Portable office | Structures | shape | 2.6 | office cabin building | M
radarEquipment | radar | Radar unit | Military | shape | 1.8 | radar equipment antenna
lightPostLarge | floodlight | Floodlight mast | Street | box | 10 | floodlight light stadium
lightPostModern | lamp_post_tall | Tall lamp post | Street | box | 8 | lamp post street light
pylon | cone_traffic | Traffic cone | Signs & Traffic | box | 0.7 | cone traffic
rail | guardrail | Guardrail | Signs & Traffic | shape | 0.75 | guardrail barrier road
railDouble | guardrail_double | Double guardrail | Signs & Traffic | shape | 1.0 | guardrail barrier road
fenceStraight | fence_mesh | Mesh fence | Fences & Walls | shape | 2.2 | fence mesh
treeLarge | tree_cypress | Cypress | Trees | shape | 7 | tree cypress conifer
`},
  'train-kit': {
    name: 'Kenney Train Kit', url: 'https://kenney.nl/assets/train-kit', items: `
railroad-straight | rail_track | Railway track | Street | shape | s2.6 | rail track railway
`},
  'watercraft-kit': {
    name: 'Kenney Watercraft Kit', url: 'https://kenney.nl/assets/watercraft-kit', items: `
buoy | buoy | Buoy | Docks & Water | box | 2.2 | buoy marker water
`},
  'space-kit': {
    name: 'Kenney Space Kit', url: 'https://kenney.nl/assets/space-kit', items: `
satelliteDish | satellite_dish | Satellite dish | Military | shape | 2.5 | satellite dish antenna radio
satelliteDish_large | satellite_dish_large | Large satellite dish | Military | shape | 4 | satellite dish antenna radar
machine_generator | generator_unit | Generator unit | Industrial | shape | 1.0 | generator machine power
machine_wireless | radio_mast_unit | Radio unit | Military | shape | 1.5 | radio antenna equipment
hangar_roundA | quonset_hut | Quonset hut | Military | shape | 4.5 | hut hangar quonset shelter | L
hangar_smallA | hangar_small | Small hangar | Structures | shape | 4 | hangar shed building | L
craterLarge | crater | Crater | Debris & Wrecks | none | 0.6 | crater hole blast
barrels | barrel_group | Barrel group | Industrial | shape | 1.0 | barrels drums group
`},
  'food-kit': {
    name: 'Kenney Food Kit', url: 'https://kenney.nl/assets/food-kit', items: `
carton | milk_carton | Milk carton | Food | none | 0.25 | carton milk drink
bottle-oil | bottle_oil | Oil bottle | Food | none | 0.3 | bottle oil kitchen
bottle-ketchup | bottle_sauce | Sauce bottle | Food | none | 0.2 | bottle sauce kitchen
soda-bottle | bottle_soda | Soda bottle | Food | none | 0.3 | bottle soda drink
wine-red | bottle_wine | Wine bottle | Food | none | 0.32 | bottle wine drink
glass | drinking_glass | Glass | Food | none | 0.12 | glass drink
cup | cup | Cup | Food | none | 0.09 | cup mug drink
bowl | bowl | Bowl | Food | none | 0.07 | bowl kitchen
plate | plate | Plate | Food | none | 0.03 | plate kitchen
cutting-board | cutting_board | Chopping board | Food | none | 0.03 | board kitchen
loaf | bread_loaf | Loaf of bread | Food | none | 0.12 | bread food
apple | apple | Apple | Food | none | 0.08 | apple fruit food
banana | bananas | Bananas | Food | none | 0.06 | banana fruit food
cabbage | cabbage | Cabbage | Food | none | 0.15 | cabbage vegetable food
carrot | carrot | Carrot | Food | none | 0.2 | carrot vegetable food
pizza-box | pizza_box | Pizza box | Food | none | 0.05 | pizza box takeaway
chinese | takeaway_box | Takeaway box | Food | none | 0.11 | takeaway box food
bag | paper_bag | Paper bag | Food | none | 0.3 | bag paper groceries
honey | jar | Jar | Food | none | 0.12 | jar honey food
`},
  'tower-defense-kit': {
    name: 'Kenney Tower Defense Kit', url: 'https://kenney.nl/assets/tower-defense-kit', items: `
detail-dirt-large | dirt_mound | Dirt mound | Debris & Wrecks | shape | 1.4 | dirt mound pile earth
detail-rocks | rocks_scatter | Scattered rocks | Rocks | none | 0.45 | rocks stones scatter
wood-structure | timber_frame | Timber frame | Structures | shape | 2.0 | timber frame scaffold wood | M
wood-structure-high | timber_frame_tall | Tall timber frame | Structures | shape | 4.0 | timber frame scaffold wood | M
`},
};
