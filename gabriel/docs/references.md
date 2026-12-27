# Where the methods come from

The code in this repo was written for it. The ideas have authors.

**Light**
- Path tracing with next event estimation and the power heuristic: Kajiya 1986; Veach and Guibas 1995
- GGX: Walter et al. 2007. Sampling only visible normals: Heitz 2018, in the spherical-cap form of Dupuy and Benyoub 2023
- Energy lost between microfacets: Turquin 2019, with Karis' fit for the directional albedo
- Rough diffuse: Oren and Nayar 1994, in the form of Fujii
- Light inside the eggshell: Burley's normalised diffusion, Christensen and Burley 2015
- Haze: single scattering with the phase function of Henyey and Greenstein 1941
- Random numbers: Sobol with Joe and Kuo's direction numbers, Owen scrambling by hashing after Burley 2020, with Vegdahl's hash;
  PCG from Jarzynski and Olano 2020; an integer hash found by Wellons' hash prospector
- Noise in the materials: Perlin's gradient noise with its exact slope, after Quilez
- Basis from a normal: Duff et al. 2017

**Fewer samples for the same picture**
- Two half buffers and non-local means that know their own noise: Rousselle, Knaus and Zwicker 2012 and 2013
- Samples where the noise is: same source, here with 16 × 16 tiles. The half-size preview is the pilot of the final film. The preview itself uses the
  first quarter of its own exposure
- Catmull-Rom look-up in nine taps when a frame borrows from its neighbours: a known trick from temporal antialiasing
- Dust: the cloud as a stack of pictures seen from the lens, after Wronski 2014, "Volumetric Fog"
- Light memory: a hash table of surface patches with jittered look-up, after Binder, Fricke and Keller 2018, "Fast Path Space
  Filtering by Jittered Spatial Hashing". Here it is filled once, before the first frame

**Matter**
- Rigid bodies in small steps: Müller et al. 2020, "Detailed Rigid Body Simulation with Extended Position Based Dynamics"
- Sharp surfaces from distance fields: surface nets, Gibson 1998
- The egg: Hügelschäffer's curve, as given by Narushin, Romanov and Griffin 2021, "Egg and math"
- Dents and grooves from hardness: classical indentation theory, Tabor 1951
- Stoneware and oak as grains held together by welds: Potyondy and Cundall 2004, "A bonded-particle model for rock"
- When a crack may run: Griffith 1921. Why two equal plates do not break alike: Weibull 1951
- How a flat thing falls through air: Andersen, Pesavento and Wang 2005, "Unsteady aerodynamics of fluttering and tumbling plates"
- Air that carries the dust: Stam 1999, "Stable Fluids"; Fedkiw, Stam and Jensen 2001, "Visual Simulation of Smoke"

**People**
- The shape of heads and expressions: Li et al. 2020, "Learning Formation of Physically-Based Face Attributes", and its
  [ICT-FaceKit](https://github.com/USC-ICT/ICT-FaceKit) (MIT)
- Round shapes from coarse nets: Catmull and Clark 1978
- Skin colour from blood and pigment: Kubelka and Munk 1931, with the absorption of haemoglobin and melanin
- Light in hair: Marschner et al. 2003, d'Eon et al. 2011, Chiang et al. 2016
- What a digital human needs, and how much of it is code: [nobody](https://github.com/EddizEge/nobody) by Ediz Ege Mercan. Read, not copied

**Engine**
- The idea of a film engine an AI can direct: [Ashen Engine](https://github.com/nkieswetter/ashen-engine) by Nick
- A window in which a person watches an agent work, and points at what should change: the Mac app of
  [ashen-engine](https://github.com/embwl0x/ashen-engine) by embwl0x. The app here is written separately
- Evaluating a film as a pure function of time, a register of failure modes, looking at frames before judging them: carried over
  from [Ashen for Claude](../../cineforge/README.md)
