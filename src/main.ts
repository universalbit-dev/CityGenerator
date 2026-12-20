import * as log from 'loglevel';
import * as dat from 'dat.gui';
import TensorFieldGUI from './ts/ui/tensor_field_gui';
import { NoiseParams } from './ts/impl/tensor_field';
import MainGUI from './ts/ui/main_gui';
import { DefaultCanvasWrapper } from './ts/ui/canvas_wrapper';
import Util from './ts/util';
import DragController from './ts/ui/drag_controller';
import DomainController from './ts/ui/domain_controller';
import Style, { ColourScheme, DefaultStyle } from './ts/ui/style';
import Vector from './ts/vector';
import ModelGenerator from './ts/model_generator';

const DEFAULT_COLOUR_SCHEME: ColourScheme = {
    bgColour: '#f5f3ee',
    bgColourIn: '#f5f3ee',
    buildingColour: '#d9cfc3',
    buildingStroke: '#bba58d',
    seaColour: '#0055aa',
    grassColour: '#c2e59c',
    minorRoadColour: '#a0a0a0',
    minorRoadOutline: '#7a7a7a',
    majorRoadColour: '#ffd265',
    majorRoadOutline: '#b58c00',
    mainRoadColour: '#ffffff',
    mainRoadOutline: '#0055aa',
    outlineSize: 1,
    minorWidth: 2,
    majorWidth: 4,
    mainWidth: 5,
    zoomBuildings: false,
    buildingModels: true,
    frameColour: '#cccccc',
    frameTextColour: '#222222',
};

declare global {
    interface Window {
        __cityGenMainInstance__?: Main;
        __cityGenGuiInstance__?: dat.GUI;
        __cityGenAnimationFrameId__?: number;
        __cityGenLoaded__?: boolean;
        __cityGenRandomBtnBound__?: boolean;
        log?: typeof log;
    }
}

function safeDestroyGui(gui?: dat.GUI): void {
    if (!gui) return;
    try {
        const dom = gui.domElement;
        if (dom && dom.parentNode) {
            dom.parentNode.removeChild(dom);
        }
        gui.destroy();
    } catch (err) {
        // dat.gui can throw Node.removeChild if already detached during teardown
        const dom = gui.domElement;
        if (dom && dom.parentNode) {
            try {
                dom.parentNode.removeChild(dom);
            } catch {
                // Ignore secondary teardown errors
            }
        }
        log.warn('Safe dat.gui cleanup caught error:', err);
    }
}

function cancelExistingLoop(): void {
    if (window.__cityGenAnimationFrameId__ !== undefined) {
        cancelAnimationFrame(window.__cityGenAnimationFrameId__);
        window.__cityGenAnimationFrameId__ = undefined;
    }
}

class Main {
    private static readonly STARTING_WIDTH = 1440;

    private tensorFolder: dat.GUI;
    private roadsFolder: dat.GUI;
    private styleFolder: dat.GUI;
    private optionsFolder: dat.GUI;

    private domainController = DomainController.getInstance();
    private gui: dat.GUI;
    private dragController: DragController;
    private tensorField: TensorFieldGUI;
    public mainGui: MainGUI;
    private isGenerating = false;
    private isDestroyed = false;

    public highDPI = true;

    private canvas: HTMLCanvasElement;
    private tensorCanvas: DefaultCanvasWrapper;
    private _style!: Style;
    public colourScheme = 'Default';
    public zoomBuildings: boolean = DEFAULT_COLOUR_SCHEME.zoomBuildings ?? false;
    public buildingModels: boolean = DEFAULT_COLOUR_SCHEME.buildingModels ?? false;
    public showFrame = false;

    private previousFrameDrawTensor = true;
    public cameraX = 0;
    public cameraY = 0;
    private firstGenerate = true;
    private modelGenerator: ModelGenerator | undefined;

    showTensorField(): boolean {
        return false;
    }

    constructor() {
        cancelExistingLoop();
        safeDestroyGui(window.__cityGenGuiInstance__);
        window.__cityGenGuiInstance__ = undefined;

        this.gui = new dat.GUI({ width: 300 });
        window.__cityGenGuiInstance__ = this.gui;

        this.tensorFolder = this.gui.addFolder('Tensor Field');
        this.roadsFolder = this.gui.addFolder('Map');
        this.styleFolder = this.gui.addFolder('Style');
        this.optionsFolder = this.gui.addFolder('Options');

        const canvasEl = document.getElementById(Util.CANVAS_ID);
        if (!(canvasEl instanceof HTMLCanvasElement)) {
            throw new Error(`Canvas element #${Util.CANVAS_ID} not found.`);
        }
        this.canvas = canvasEl;
        this.tensorCanvas = new DefaultCanvasWrapper(this.canvas);

        const screenWidth = this.domainController.screenDimensions.x;
        if (screenWidth > Main.STARTING_WIDTH) {
            this.domainController.zoom = screenWidth / Main.STARTING_WIDTH;
        }

        const noiseParamsPlaceholder: NoiseParams = {
            globalNoise: false,
            noiseSizePark: 20,
            noiseAnglePark: 90,
            noiseSizeGlobal: 30,
            noiseAngleGlobal: 20,
        };

        this.dragController = new DragController(this.gui);
        this.tensorField = new TensorFieldGUI(this.tensorFolder, this.dragController, true, noiseParamsPlaceholder);
        this.mainGui = new MainGUI(this.roadsFolder, this.tensorField, () => this.tensorFolder.close());

        this.setupStyleControls();
        this.setupOptionsAndDownloads();
        this.changeColourScheme(this.colourScheme, false);

        this.tensorField.setRecommended();

        const zoomController = this.gui.add(this.domainController, 'zoom');
        this.domainController.setZoomUpdate(() => zoomController.updateDisplay());
        this.gui.add(this, 'generate');

        this.scheduleUpdate();
    }

    private scheduleUpdate(): void {
        if (this.isDestroyed) return;
        window.__cityGenAnimationFrameId__ = requestAnimationFrame(() => this.update());
    }

    public destroy(): void {
        this.isDestroyed = true;
        cancelExistingLoop();
        if (window.__cityGenGuiInstance__ === this.gui) {
            safeDestroyGui(this.gui);
            window.__cityGenGuiInstance__ = undefined;
        }
    }

    private setupStyleControls(): void {
        this.styleFolder.add(this, 'colourScheme' as any).onChange((val: string) => {
            try {
                this.changeColourScheme(val, true);
            } catch (error) {
                console.error('Error changing colour scheme:', error);
            }
        });

        this.styleFolder.add(this, 'zoomBuildings' as any).onChange((val: boolean) => {
            try {
                this.previousFrameDrawTensor = true;
                if (this._style) this._style.zoomBuildings = val;
            } catch (error) {
                console.error('Error updating zoom buildings:', error);
            }
        });

        this.styleFolder.add(this, 'buildingModels' as any).onChange((val: boolean) => {
            try {
                this.previousFrameDrawTensor = true;
                if (this._style) this._style.showBuildingModels = val;
            } catch (error) {
                console.error('Error updating building models:', error);
            }
        });

        this.styleFolder.add(this, 'showFrame' as any).onChange((val: boolean) => {
            try {
                this.previousFrameDrawTensor = true;
                if (this._style) this._style.showFrame = val;
            } catch (error) {
                console.error('Error updating show frame:', error);
            }
        });

        this.styleFolder.add(this, 'cameraX' as any, -15, 15).step(1).onChange(() => {
            try {
                this.setCameraDirection();
            } catch (error) {
                console.error('Error setting camera direction for X:', error);
            }
        });
        this.styleFolder.add(this, 'cameraY' as any, -15, 15).step(1).onChange(() => {
            try {
                this.setCameraDirection();
            } catch (error) {
                console.error('Error setting camera direction for Y:', error);
            }
        });
    }

    private setupOptionsAndDownloads(): void {
        this.optionsFolder.add(this.tensorField, 'drawCentre');
        this.optionsFolder.add(this, 'highDPI').onChange((high: boolean) => this.changeCanvasScale(high));
    }

    async triggerGeneration(): Promise<void> {
        if (this.isGenerating || this.isDestroyed) return;
        this.isGenerating = true;
        try {
            if (this.mainGui && typeof this.mainGui.generateEverything === 'function') {
                await this.mainGui.generateEverything();
            } else {
                console.error('mainGui is not initialized or generateEverything is missing.');
            }
        } finally {
            this.isGenerating = false;
        }
    }

    async generate(): Promise<void> {
        if (!this.firstGenerate) {
            this.tensorField.setRecommended();
        } else {
            this.firstGenerate = false;
        }
        await this.triggerGeneration();
    }

    changeColourScheme(scheme: string, refreshGui = true): void {
        const colourScheme: ColourScheme = DEFAULT_COLOUR_SCHEME;
        this.zoomBuildings = colourScheme.zoomBuildings ?? false;
        this.buildingModels = colourScheme.buildingModels ?? false;
        if (refreshGui && this.styleFolder) {
            Util.updateGui(this.styleFolder);
        }
        this._style = new DefaultStyle(
            this.canvas,
            this.dragController,
            { ...colourScheme },
            scheme.startsWith('Heightmap'),
        );
        this._style.showFrame = this.showFrame;
        this.changeCanvasScale(this.highDPI);
    }

    changeCanvasScale(high: boolean): void {
        const value = high ? 2 : 1;
        if (this._style) this._style.canvasScale = value;
        if (this.tensorCanvas) this.tensorCanvas.canvasScale = value;
    }

    setCameraDirection(): void {
        this.domainController.cameraDirection = new Vector(this.cameraX / 10, this.cameraY / 10);
    }

    update(): void {
        if (this.isDestroyed) return;

        if (this.modelGenerator) {
            let continueUpdate = true;
            const start = performance.now();
            while (continueUpdate && performance.now() - start < 100) {
                continueUpdate = this.modelGenerator.update();
            }
        }
        if (this._style) this._style.update();
        if (this.mainGui) this.mainGui.update();
        this.draw();
        this.scheduleUpdate();
    }

    draw(): void {
        const isTensorField = this.showTensorField();
        this.dragController.setDragDisabled(!isTensorField);

        if (isTensorField) {
            this.previousFrameDrawTensor = true;
            this.tensorField.draw(this.tensorCanvas);
        } else {
            if (this.previousFrameDrawTensor) {
                this.previousFrameDrawTensor = false;
                this.mainGui.draw(this._style, true);
            } else {
                this.mainGui.draw(this._style);
            }
        }
    }
}

async function initCityGenerator(): Promise<void> {
    if (window.__cityGenLoaded__) return;
    window.__cityGenLoaded__ = true;

    try {
        if (window.__cityGenMainInstance__) {
            window.__cityGenMainInstance__.destroy();
            window.__cityGenMainInstance__ = undefined;
        }

        const mainInstance = new Main();
        window.__cityGenMainInstance__ = mainInstance;

        await mainInstance.triggerGeneration();

        const randomBtn = document.getElementById('random-city-model-btn');
        if (randomBtn && !window.__cityGenRandomBtnBound__) {
            window.__cityGenRandomBtnBound__ = true;
            randomBtn.addEventListener('click', async () => {
                const active = window.__cityGenMainInstance__;
                if (active) {
                    await active.triggerGeneration();
                }
            });
        }
    } catch (err) {
        window.__cityGenLoaded__ = false;
        console.error('Failed to initialize CityGenerator:', err);
    }
}

(window as any).log = log;

if (document.readyState === 'complete') {
    void initCityGenerator();
} else {
    window.addEventListener('load', () => {
        void initCityGenerator();
    }, { once: true });
}

